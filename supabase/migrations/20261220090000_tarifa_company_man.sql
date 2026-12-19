-- La tarifa del Company Man pasa a ser siempre por persona: cada Company Man tiene sus filas en op_parametros_pago
-- (persona_id) con las tarifas CM. Las filas generales quedan para Aequora y el gross-up (sus columnas CM quedan
-- como respaldo y ya no se editan). Al dar de alta un Company Man se le copian las tarifas CM generales vigentes.
alter table public.op_parametros_pago drop constraint if exists op_parametros_pago_neto_general;

insert into public.op_parametros_pago (proyecto_id, persona_id, vigente_desde, neto_dia, cm_overlap, cm_mob_demob, cm_standby)
select g.proyecto_id, p.id, g.vigente_desde, g.neto_dia, g.cm_overlap, g.cm_mob_demob, g.cm_standby
from public.op_parametros_pago g
join public.op_personal p on p.proyecto_id = g.proyecto_id
where g.persona_id is null
  and not exists (select 1 from public.op_parametros_pago x where x.persona_id = p.id);

create or replace function public.op_tarifa_nuevo_cm() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.op_parametros_pago (proyecto_id, persona_id, vigente_desde, neto_dia, cm_overlap, cm_mob_demob, cm_standby)
  select g.proyecto_id, new.id, g.vigente_desde, g.neto_dia, g.cm_overlap, g.cm_mob_demob, g.cm_standby
  from public.op_parametros_pago g
  where g.proyecto_id = new.proyecto_id and g.persona_id is null;
  return new;
end $$;
revoke all on function public.op_tarifa_nuevo_cm() from public, anon, authenticated;

drop trigger if exists op_personal_tarifa on public.op_personal;
create trigger op_personal_tarifa after insert on public.op_personal for each row execute function public.op_tarifa_nuevo_cm();
