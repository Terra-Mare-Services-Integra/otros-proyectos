-- Borrar una persona no borra sus movimientos: hay que desactivarla (activo = false).
alter table public.op_movimientos drop constraint op_movimientos_persona_id_proyecto_id_fkey;
alter table public.op_movimientos add constraint op_movimientos_persona_id_proyecto_id_fkey
  foreign key (persona_id, proyecto_id) references public.op_personal (id, proyecto_id) on delete restrict;
