-- Etapa 4: seguimiento después de presentar (HES, factura, envío, cobro y presupuesto en Xubio).
alter table public.op_certificados
  add column if not exists hes_ruta text,                         -- PDF de la HES (bucket otros-proyectos)
  add column if not exists factura_ruta text,                     -- PDF de la factura
  add column if not exists mail_enviado date,                     -- fecha en que se envió la factura al cliente
  add column if not exists xubio jsonb not null default '{}';     -- presupuesto en Xubio: transaccion_id, numero, total, enviado_at

comment on column public.op_certificados.factura_recepcion is 'Fecha de recepción de la factura por el cliente: vencimiento = recepción + plazo.';
