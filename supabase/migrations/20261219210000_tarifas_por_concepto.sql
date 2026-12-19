-- Lo que cobra el Company Man por día depende del concepto (igual para local y extranjero) y lo que cobra Aequora
-- por día es un total fijo. neto_dia queda como tarifa del CM en Offshore y de respaldo para los demás conceptos.
-- Aequora: si aequora_dia_* es null se usa el esquema anterior (tarifa del CM + aequora_* como margen).
alter table public.op_parametros_pago
  add column if not exists cm_overlap numeric(12, 2) check (cm_overlap >= 0),
  add column if not exists cm_mob_demob numeric(12, 2) check (cm_mob_demob >= 0),
  add column if not exists cm_standby numeric(12, 2) check (cm_standby >= 0),
  add column if not exists aequora_dia_offshore numeric(12, 2) check (aequora_dia_offshore >= 0),
  add column if not exists aequora_dia_overlap numeric(12, 2) check (aequora_dia_overlap >= 0),
  add column if not exists aequora_dia_mob_demob numeric(12, 2) check (aequora_dia_mob_demob >= 0),
  add column if not exists aequora_dia_standby numeric(12, 2) check (aequora_dia_standby >= 0);
comment on column public.op_parametros_pago.neto_dia is 'Lo que cobra el Company Man por día embarcado (Offshore); respaldo para los otros conceptos.';
