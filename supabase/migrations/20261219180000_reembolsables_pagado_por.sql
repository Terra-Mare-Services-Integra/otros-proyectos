-- Quién pagó cada reembolsable. Se le cobra igual al cliente; si lo pagó Aequora, TM se lo devuelve en la repartija.
alter table public.op_reembolsables
  add column if not exists pagado_por text not null default 'tm' check (pagado_por in ('tm', 'aequora'));

-- Pasar un comprobante de reembolsable a costo interno (o al revés) no puede tocar uno de un certificado presentado:
-- eso ya lo impide op_reembolsables_borrar. pagado_por sí se puede cambiar después (no altera lo certificado).
