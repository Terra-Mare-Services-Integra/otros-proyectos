-- Tarifa propia de un Company Man: una fila de op_parametros_pago con persona_id. Sus columnas CM (neto_dia, cm_*)
-- no vacías reemplazan a las de la fila general vigente a esa fecha; lo demás (Aequora, gross-up) sale siempre de la general.
alter table public.op_parametros_pago
  add column if not exists persona_id uuid references public.op_personal (id) on delete cascade;
alter table public.op_parametros_pago drop constraint if exists op_parametros_pago_proyecto_id_vigente_desde_key;
alter table public.op_parametros_pago alter column neto_dia drop not null;
alter table public.op_parametros_pago add constraint op_parametros_pago_neto_general check (persona_id is not null or neto_dia is not null);
create unique index if not exists op_parametros_pago_vigencia
  on public.op_parametros_pago (proyecto_id, coalesce(persona_id, '00000000-0000-0000-0000-000000000000'::uuid), vigente_desde);
