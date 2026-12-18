-- Etapa 3: guardar (o rehacer) el borrador de un certificado en una sola transacción:
-- cabecera con totales + snapshot de líneas + comprobantes asignados al certificado.
-- Corre con los permisos del usuario (security invoker): RLS y triggers de congelado siguen aplicando.

create or replace function public.op_guardar_borrador(p_proyecto uuid, p_cert jsonb, p_items jsonb, p_reembolsables uuid[])
returns uuid language plpgsql security invoker set search_path = public as $$
declare
  v_id uuid := nullif(p_cert ->> 'id', '')::uuid;
  v_desde date := (p_cert ->> 'desde')::date;
  v_hasta date := (p_cert ->> 'hasta')::date;
  v_reemb uuid[] := coalesce(p_reembolsables, '{}');
  v_ultimo date;
  v_numero int;
  v_estado text;
  v_asignados int;
begin
  if not public.op_puede_editar() then
    raise exception 'No tenés permiso para certificar';
  end if;
  if v_desde is null or v_hasta is null or v_hasta < v_desde then
    raise exception 'Período inválido: la fecha de cierre tiene que ser igual o posterior al inicio';
  end if;

  if v_id is null then
    if exists (select 1 from op_certificados where proyecto_id = p_proyecto and estado = 'borrador') then
      raise exception 'Ya hay un certificado en borrador: rehacelo o borralo antes de crear otro';
    end if;
    select max(hasta), coalesce(max(numero), 0) + 1 into v_ultimo, v_numero
      from op_certificados where proyecto_id = p_proyecto;
  else
    select estado, numero into v_estado, v_numero
      from op_certificados where id = v_id and proyecto_id = p_proyecto for update;
    if v_estado is null then raise exception 'No se encontró el certificado'; end if;
    if v_estado <> 'borrador' then raise exception 'El certificado % ya fue presentado: no se recalcula', v_numero; end if;
    select max(hasta) into v_ultimo from op_certificados where proyecto_id = p_proyecto and id <> v_id;
  end if;
  if v_ultimo is not null and v_desde <= v_ultimo then
    raise exception 'El período se superpone con el certificado anterior (cerrado al %)', to_char(v_ultimo, 'DD/MM/YYYY');
  end if;

  if v_id is null then
    insert into op_certificados (proyecto_id, numero, desde, hasta, total_tarifados, total_reembolsables, fee, total)
    values (p_proyecto, v_numero, v_desde, v_hasta,
            (p_cert ->> 'total_tarifados')::numeric, (p_cert ->> 'total_reembolsables')::numeric,
            (p_cert ->> 'fee')::numeric, (p_cert ->> 'total')::numeric)
    returning id into v_id;
  else
    update op_certificados set
      desde = v_desde, hasta = v_hasta,
      total_tarifados = (p_cert ->> 'total_tarifados')::numeric,
      total_reembolsables = (p_cert ->> 'total_reembolsables')::numeric,
      fee = (p_cert ->> 'fee')::numeric, total = (p_cert ->> 'total')::numeric,
      pdf_ruta = null, excel_ruta = null
    where id = v_id;
    delete from op_certificado_items where certificado_id = v_id;
    update op_reembolsables set certificado_id = null where certificado_id = v_id;
  end if;

  insert into op_certificado_items (certificado_id, orden, nivel, concepto, categoria, etiqueta, detalle, persona,
                                    persona_id, movimiento_id, reembolsable_id, desde, hasta, cantidad, tarifa, importe, datos)
  select v_id, i.orden, i.nivel, coalesce(i.concepto, ''), i.categoria, coalesce(i.etiqueta, ''), coalesce(i.detalle, ''),
         coalesce(i.persona, ''), i.persona_id, i.movimiento_id, i.reembolsable_id, i.desde, i.hasta,
         i.cantidad, i.tarifa, i.importe, coalesce(i.datos, '{}')
    from jsonb_to_recordset(coalesce(p_items, '[]')) as i(
      orden int, nivel text, concepto text, categoria text, etiqueta text, detalle text, persona text,
      persona_id uuid, movimiento_id uuid, reembolsable_id uuid, desde date, hasta date,
      cantidad numeric, tarifa numeric, importe numeric, datos jsonb);

  update op_reembolsables set certificado_id = v_id
   where proyecto_id = p_proyecto and id = any(v_reemb) and certificado_id is null;
  get diagnostics v_asignados = row_count;
  if v_asignados <> cardinality(v_reemb) then
    raise exception 'Algún comprobante ya está en otro certificado o fue borrado: recargá la página y volvé a calcular';
  end if;

  return v_id;
end $$;

revoke all on function public.op_guardar_borrador(uuid, jsonb, jsonb, uuid[]) from public, anon;
grant execute on function public.op_guardar_borrador(uuid, jsonb, jsonb, uuid[]) to authenticated;
