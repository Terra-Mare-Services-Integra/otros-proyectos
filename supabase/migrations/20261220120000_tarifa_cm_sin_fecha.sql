-- La tarifa de cada Company Man es una sola, sin fecha: una fila por persona que rige siempre.
update public.op_parametros_pago set vigente_desde = '2000-01-01' where persona_id is not null;

create or replace function public.op_tarifa_nuevo_cm() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.op_parametros_pago (proyecto_id, persona_id, vigente_desde, neto_dia, cm_overlap, cm_mob_demob, cm_standby)
  select g.proyecto_id, new.id, date '2000-01-01', g.neto_dia, g.cm_overlap, g.cm_mob_demob, g.cm_standby
  from public.op_parametros_pago g
  where g.proyecto_id = new.proyecto_id and g.persona_id is null
  order by g.vigente_desde desc
  limit 1;
  return new;
end $$;
