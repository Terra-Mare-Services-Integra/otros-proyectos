-- Otros Proyectos: proyectos puntuales de Terra Mare con personal por día + reembolsables + certificación
-- mensual al cliente. Primer proyecto: Company Man VMOS.
-- Corre sobre el Supabase de Terra Mare (mismo login y accesos que el portal). Tablas op_*.
-- Accesos en tm_accesos.modulos: 'proyectos' (ve, sin costos) / 'proyectos-edita' (carga y ve costos);
-- tm_admins ven y editan todo.
-- Tarifas, pagos y demás valores reales NO van en este repo (es público): se cargan en la base.
-- El tipo de cambio sale de public.serie_usd (BNA divisa vendedor, la sincroniza Loading Masters).

-- ─── Permisos ────────────────────────────────────────────────────────────────
create or replace function public.op_puede_ver()
returns boolean language sql stable security definer set search_path = public as $$
  select public.tm_es_admin() or exists (
    select 1 from public.tm_accesos where user_id = auth.uid() and modulos && array['proyectos', 'proyectos-edita'])
$$;

create or replace function public.op_puede_editar()
returns boolean language sql stable security definer set search_path = public as $$
  select public.tm_es_admin() or exists (
    select 1 from public.tm_accesos where user_id = auth.uid() and 'proyectos-edita' = any(modulos))
$$;

create or replace function public.op_email() returns text language sql stable as $$ select lower(auth.jwt() ->> 'email') $$;

create or replace function public.op_tocar()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.updated_by := public.op_email();
  return new;
end $$;

-- ─── Proyectos ───────────────────────────────────────────────────────────────
create table public.op_proyectos (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(trim(nombre)) > 0),
  cliente text not null default '',
  cliente_cuit text not null default '',
  contrato_nro text not null default '',
  pedido_nro text not null default '',
  moneda text not null default 'USD' check (moneda in ('USD', 'ARS')),
  fecha_inicio date,
  estado text not null default 'activo' check (estado in ('activo', 'pausado', 'cerrado')),
  representante_comitente text not null default '',
  contactos jsonb not null default '[]',          -- [{nombre, rol, email}]
  fee_pct numeric(6, 4) not null default 0 check (fee_pct >= 0 and fee_pct < 1),
  precio_referencia numeric(14, 2),
  datos jsonb not null default '{}',              -- emisor, mail de facturas, cláusulas, firmante, etc.
  firma_ruta text,                                -- imagen de la firma del apoderado (bucket otros-proyectos)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text default public.op_email()
);
create trigger op_proyectos_tocar before update on public.op_proyectos for each row execute function public.op_tocar();

-- ─── Tarifas al cliente (por concepto y categoría, con vigencia) ─────────────
create table public.op_tarifas (
  id uuid primary key default gen_random_uuid(),
  proyecto_id uuid not null references public.op_proyectos (id) on delete cascade,
  concepto text not null check (concepto in ('offshore', 'mob_demob', 'overlap', 'standby')),
  categoria text not null check (categoria in ('local', 'extranjero')),
  etiqueta text not null,                         -- como figura en el certificado del cliente
  detalle text not null default '',               -- nombre del Anexo (ej. "Offshore Service Day")
  orden int not null default 0,
  siempre_visible boolean not null default true,  -- false: la fila sale en el certificado solo si hay días
  tarifa numeric(14, 2),                          -- null = "según ocurrencia" (se carga en el movimiento)
  unidad text not null default 'DIA',
  vigente_desde date not null,
  created_at timestamptz not null default now(),
  unique (proyecto_id, concepto, categoria, vigente_desde)
);

-- ─── Personal del proyecto ───────────────────────────────────────────────────
create table public.op_personal (
  id uuid primary key default gen_random_uuid(),
  proyecto_id uuid not null references public.op_proyectos (id) on delete cascade,
  nombre text not null check (length(trim(nombre)) > 0),
  categoria text not null check (categoria in ('local', 'extranjero')),
  identificacion text not null default '',        -- CUIT o ID / pasaporte
  condicion_fiscal text check (condicion_fiscal in ('RI', 'monotributo', 'exterior')),
  activo boolean not null default true,
  orden int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text default public.op_email(),
  unique (id, proyecto_id)
);
create trigger op_personal_tocar before update on public.op_personal for each row execute function public.op_tocar();

-- ─── Movimientos (días) ──────────────────────────────────────────────────────
-- hasta null = en curso. Días = hasta − desde + 1.
-- certifica_como: solo para overlap; el saliente puede certificarse como 'offshore'.
-- tarifa_manual: para standby "según ocurrencia".
create table public.op_movimientos (
  id uuid primary key default gen_random_uuid(),
  proyecto_id uuid not null,
  persona_id uuid not null,
  tipo text not null check (tipo in ('mob', 'offshore', 'overlap', 'demob', 'standby')),
  desde date not null,
  hasta date,
  certifica_como text check (certifica_como in ('overlap', 'offshore')),
  tarifa_manual numeric(14, 2) check (tarifa_manual is null or tarifa_manual >= 0),
  observaciones text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text default public.op_email(),
  foreign key (persona_id, proyecto_id) references public.op_personal (id, proyecto_id) on delete cascade, -- cambiado a restrict en 20261218150000
  check (hasta is null or hasta >= desde),
  check (certifica_como is null or tipo = 'overlap')
);
create trigger op_movimientos_tocar before update on public.op_movimientos for each row execute function public.op_tocar();
create index op_movimientos_persona on public.op_movimientos (persona_id, desde);

-- Una persona no puede tener dos movimientos que se pisen (ni siquiera un día).
create or replace function public.op_movimientos_sin_solapar()
returns trigger language plpgsql as $$
declare otro record;
begin
  select tipo, desde, hasta into otro from public.op_movimientos m
   where m.persona_id = new.persona_id and m.id <> new.id
     and daterange(m.desde, coalesce(m.hasta, 'infinity'::date), '[]') && daterange(new.desde, coalesce(new.hasta, 'infinity'::date), '[]')
   limit 1;
  if found then
    raise exception 'La persona ya tiene un movimiento % (%) que se superpone',
      otro.tipo, to_char(otro.desde, 'DD/MM/YYYY') || coalesce(' al ' || to_char(otro.hasta, 'DD/MM/YYYY'), ' en curso');
  end if;
  return new;
end $$;
create trigger op_movimientos_sin_solapar before insert or update on public.op_movimientos
  for each row execute function public.op_movimientos_sin_solapar();

-- ─── Certificados ────────────────────────────────────────────────────────────
create table public.op_certificados (
  id uuid primary key default gen_random_uuid(),
  proyecto_id uuid not null references public.op_proyectos (id) on delete cascade,
  numero int not null check (numero > 0),
  desde date not null,
  hasta date not null,
  estado text not null default 'borrador'
    check (estado in ('borrador', 'presentado', 'hes_recibida', 'facturado', 'cobrado')),
  -- snapshot de totales (USD sin IVA)
  total_tarifados numeric(14, 2),
  total_reembolsables numeric(14, 2),
  fee numeric(14, 2),
  total numeric(14, 2),
  fecha_presentacion date,
  -- HES
  hes_nro text not null default '',
  hes_total numeric(14, 2),
  hes_fecha date,
  -- factura
  factura_nro text not null default '',           -- 'A 00003-00000027'
  factura_fecha date,
  factura_tc numeric(12, 4),
  factura_tc_fecha date,
  factura_recepcion date,
  vencimiento date,
  cobro_estimado date,
  cobro_fecha date,
  iva_cobro text check (iva_cobro in ('efectivo', 'certiva')),
  -- archivos generados (bucket otros-proyectos)
  pdf_ruta text,
  excel_ruta text,
  notas text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text default public.op_email(),
  unique (proyecto_id, numero),
  check (hasta >= desde)
);
create trigger op_certificados_tocar before update on public.op_certificados for each row execute function public.op_tocar();

-- Un certificado que dejó de ser borrador no cambia de número, período ni totales.
create or replace function public.op_certificado_congelado()
returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.estado <> 'borrador' then raise exception 'El certificado % ya fue presentado: no se puede borrar', old.numero; end if;
    return old;
  end if;
  if old.estado <> 'borrador' and (
       new.numero, new.desde, new.hasta, new.total_tarifados, new.total_reembolsables, new.fee, new.total, new.proyecto_id)
       is distinct from
       (old.numero, old.desde, old.hasta, old.total_tarifados, old.total_reembolsables, old.fee, old.total, old.proyecto_id) then
    raise exception 'El certificado % ya fue presentado: no se recalcula', old.numero;
  end if;
  return new;
end $$;
create trigger op_certificado_congelado before update or delete on public.op_certificados
  for each row execute function public.op_certificado_congelado();

-- Snapshot de cada línea certificada.
-- nivel 'detalle': un tramo de días (concepto, categoría, persona, desde/hasta, cantidad = días, tarifa, importe).
-- nivel 'reembolsable': un comprobante (cantidad = 1, importe = USD neto; datos = proveedor, comprobante, ARS, TC).
create table public.op_certificado_items (
  id uuid primary key default gen_random_uuid(),
  certificado_id uuid not null references public.op_certificados (id) on delete cascade,
  orden int not null default 0,
  nivel text not null check (nivel in ('detalle', 'reembolsable')),
  concepto text not null default '',
  categoria text,
  etiqueta text not null default '',
  detalle text not null default '',
  persona text not null default '',
  persona_id uuid,
  movimiento_id uuid,
  reembolsable_id uuid,
  desde date,
  hasta date,
  cantidad numeric(14, 2) not null,
  tarifa numeric(14, 2) not null,
  importe numeric(14, 2) not null,
  datos jsonb not null default '{}'
);
create index op_certificado_items_cert on public.op_certificado_items (certificado_id, orden);

create or replace function public.op_items_congelados()
returns trigger language plpgsql as $$
declare est text;
begin
  select estado into est from public.op_certificados where id = coalesce(new.certificado_id, old.certificado_id);
  if est is not null and est <> 'borrador' then
    raise exception 'El certificado ya fue presentado: su detalle no cambia';
  end if;
  return coalesce(new, old);
end $$;
create trigger op_items_congelados before insert or update or delete on public.op_certificado_items
  for each row execute function public.op_items_congelados();

-- ─── Reembolsables ───────────────────────────────────────────────────────────
-- Netos de IVA en ARS; el IVA es solo informativo. tc = BNA divisa vendedor de la fecha del comprobante
-- (o del último día hábil anterior: tc_fecha dice cuál se usó). importe_usd = ROUND(neto_ars / tc, 2).
create table public.op_reembolsables (
  id uuid primary key default gen_random_uuid(),
  proyecto_id uuid not null references public.op_proyectos (id) on delete cascade,
  personas uuid[] not null default '{}',
  item text not null check (item in ('R1', 'R2', 'R3')),
  concepto text not null default '',
  proveedor text not null check (length(trim(proveedor)) > 0),
  proveedor_cuit text not null default '',
  tipo_comprobante text not null default 'FC A',
  numero text not null check (length(trim(numero)) > 0),
  fecha date not null,
  neto_ars numeric(16, 2) not null check (neto_ars > 0),
  iva_ars numeric(16, 2),
  total_ars numeric(16, 2),
  tc numeric(12, 4),
  tc_fecha date,
  tc_manual boolean not null default false,
  importe_usd numeric(14, 2),
  archivo_ruta text,
  certificado_id uuid references public.op_certificados (id) on delete set null,
  clave text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text default public.op_email()
);
create trigger op_reembolsables_tocar before update on public.op_reembolsables for each row execute function public.op_tocar();

-- Clave del comprobante: proveedor (CUIT si lo hay, si no el nombre normalizado) + tipo + punto de venta + número.
-- Misma regla que claveComprobante() en src/lib/calculo/reembolsables.js.
create or replace function public.op_clave_comprobante(proveedor text, cuit text, tipo text, numero text)
returns text language plpgsql immutable as $$
declare
  prov text := regexp_replace(coalesce(cuit, ''), '\D', '', 'g');
  partes text[];
  pv bigint := 0;
  nro bigint := 0;
begin
  if length(prov) <> 11 then
    prov := lower(regexp_replace(translate(coalesce(proveedor, ''), 'áéíóúÁÉÍÓÚàèìòùÀÈÌÒÙäëïöüÄËÏÖÜñÑ', 'aeiouAEIOUaeiouAEIOUaeiouAEIOUnN'), '[^a-zA-Z0-9]', '', 'g'));
  end if;
  partes := regexp_split_to_array(regexp_replace(coalesce(numero, ''), '[^0-9-]', '', 'g'), '-');
  if array_length(partes, 1) >= 2 then
    pv := coalesce(nullif(partes[1], '')::bigint, 0);
    nro := coalesce(nullif(partes[array_length(partes, 1)], '')::bigint, 0);
  else
    nro := coalesce(nullif(partes[1], '')::bigint, 0);
  end if;
  return prov || '|' || upper(regexp_replace(coalesce(tipo, ''), '[^a-zA-Z]', '', 'g')) || '|' || pv || '-' || nro;
end $$;

create or replace function public.op_reembolsables_antes()
returns trigger language plpgsql as $$
declare est text;
begin
  new.clave := public.op_clave_comprobante(new.proveedor, new.proveedor_cuit, new.tipo_comprobante, new.numero);
  -- un comprobante de un certificado ya presentado no se toca
  if tg_op = 'UPDATE' and old.certificado_id is not null then
    select estado into est from public.op_certificados where id = old.certificado_id;
    if est is not null and est <> 'borrador' and (
         new.neto_ars, new.tc, new.importe_usd, new.fecha, new.certificado_id, new.clave)
         is distinct from (old.neto_ars, old.tc, old.importe_usd, old.fecha, old.certificado_id, old.clave) then
      raise exception 'El comprobante ya está en un certificado presentado';
    end if;
  end if;
  return new;
end $$;
create trigger op_reembolsables_antes before insert or update on public.op_reembolsables
  for each row execute function public.op_reembolsables_antes();

create or replace function public.op_reembolsables_borrar()
returns trigger language plpgsql as $$
declare est text;
begin
  if old.certificado_id is not null then
    select estado into est from public.op_certificados where id = old.certificado_id;
    if est is not null and est <> 'borrador' then
      raise exception 'El comprobante ya está en un certificado presentado: no se puede borrar';
    end if;
  end if;
  return old;
end $$;
create trigger op_reembolsables_borrar before delete on public.op_reembolsables
  for each row execute function public.op_reembolsables_borrar();

create unique index op_reembolsables_sin_duplicar on public.op_reembolsables (proyecto_id, clave);
create index op_reembolsables_fecha on public.op_reembolsables (proyecto_id, fecha);

-- ─── Parámetros de pago (costo interno; nunca va al cliente) ─────────────────
create table public.op_parametros_pago (
  id uuid primary key default gen_random_uuid(),
  proyecto_id uuid not null references public.op_proyectos (id) on delete cascade,
  vigente_desde date not null,
  neto_dia numeric(12, 2) not null check (neto_dia >= 0),                   -- sueldo neto diario del CM
  grossup_extranjero numeric(12, 10) not null default 0 check (grossup_extranjero >= 0),
  aequora_offshore numeric(12, 2) not null default 0,
  aequora_overlap numeric(12, 2) not null default 0,
  aequora_mob_demob numeric(12, 2) not null default 0,
  aequora_standby numeric(12, 2) not null default 0,
  notas text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text default public.op_email(),
  unique (proyecto_id, vigente_desde)
);
create trigger op_parametros_pago_tocar before update on public.op_parametros_pago for each row execute function public.op_tocar();

-- ─── RLS ─────────────────────────────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['op_proyectos', 'op_tarifas', 'op_personal', 'op_movimientos', 'op_certificados',
                           'op_certificado_items', 'op_reembolsables'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('create policy "%s: ver" on public.%I for select to authenticated using (public.op_puede_ver())', t, t);
    execute format('create policy "%s: editar" on public.%I for all to authenticated using (public.op_puede_editar()) with check (public.op_puede_editar())', t, t);
  end loop;
end $$;

-- Los costos solo los ve quien edita.
alter table public.op_parametros_pago enable row level security;
revoke all on public.op_parametros_pago from anon;
create policy "op_parametros_pago: editar" on public.op_parametros_pago for all to authenticated
  using (public.op_puede_editar()) with check (public.op_puede_editar());

-- El TC BNA divisa vendedor (serie de Loading Masters) también lo leen los usuarios de este módulo.
create policy "otros proyectos leen" on public.serie_usd for select to authenticated using (public.op_puede_ver());

-- Importar el CSV del BNA: agrega solo las fechas que faltan y devuelve las que difieren de lo guardado.
-- filas = [{"fecha": "2026-10-23", "venta": 1529.5}, ...]
create or replace function public.op_importar_tc(filas jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  f jsonb;
  guardado numeric;
  agregadas int := 0;
  iguales int := 0;
  distintas jsonb := '[]';
begin
  if not public.op_puede_editar() then raise exception 'No autorizado'; end if;
  for f in select * from jsonb_array_elements(filas) loop
    if (f ->> 'venta')::numeric <= 0 then continue; end if;
    select valor into guardado from public.serie_usd where fecha = (f ->> 'fecha')::date;
    if not found then
      insert into public.serie_usd (fecha, valor) values ((f ->> 'fecha')::date, (f ->> 'venta')::numeric);
      agregadas := agregadas + 1;
    elsif guardado = (f ->> 'venta')::numeric then
      iguales := iguales + 1;
    else
      distintas := distintas || jsonb_build_object('fecha', f ->> 'fecha', 'csv', (f ->> 'venta')::numeric, 'guardado', guardado);
    end if;
  end loop;
  return jsonb_build_object('agregadas', agregadas, 'iguales', iguales, 'distintas', distintas);
end $$;

revoke all on function public.op_puede_ver(), public.op_puede_editar(), public.op_importar_tc(jsonb) from public, anon;
grant execute on function public.op_puede_ver(), public.op_puede_editar(), public.op_importar_tc(jsonb) to authenticated;

-- ─── Archivos (bucket privado) ───────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit)
values ('otros-proyectos', 'otros-proyectos', false, 52428800)
on conflict (id) do nothing;

create policy "otros-proyectos archivos: ver" on storage.objects for select to authenticated
  using (bucket_id = 'otros-proyectos' and public.op_puede_ver());
create policy "otros-proyectos archivos: subir" on storage.objects for insert to authenticated
  with check (bucket_id = 'otros-proyectos' and public.op_puede_editar());
create policy "otros-proyectos archivos: actualizar" on storage.objects for update to authenticated
  using (bucket_id = 'otros-proyectos' and public.op_puede_editar());
create policy "otros-proyectos archivos: borrar" on storage.objects for delete to authenticated
  using (bucket_id = 'otros-proyectos' and public.op_puede_editar());
