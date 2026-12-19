-- Costos internos del proyecto (no se cobran al cliente) y pagos a Company Man / Aequora para el cashflow interno.
-- Solo los ve y edita quien puede editar el módulo (como los parámetros de pago).

create table public.op_costos (
  id uuid primary key default gen_random_uuid(),
  proyecto_id uuid not null references public.op_proyectos (id) on delete cascade,
  fecha date not null,
  concepto text not null check (length(trim(concepto)) > 0),
  proveedor text not null default '',
  comprobante text not null default '',
  moneda text not null default 'ARS' check (moneda in ('ARS', 'USD')),
  importe numeric(16, 2) not null check (importe > 0),          -- neto sin IVA, en su moneda
  tc numeric(12, 4),                                              -- solo ARS: BNA divisa vendedor
  tc_fecha date,
  tc_manual boolean not null default false,
  importe_usd numeric(14, 2) not null check (importe_usd > 0),
  pagado_por text not null default 'tm' check (pagado_por in ('tm', 'aequora')),
  a_cargo_de text not null default 'tm' check (a_cargo_de in ('tm', 'aequora')),
  recargo_pct numeric(6, 4) not null default 0 check (recargo_pct >= 0 and recargo_pct < 1), -- al pasarlo a la otra empresa
  certificado_id uuid references public.op_certificados (id) on delete set null,          -- null = según la fecha
  archivo_ruta text,
  notas text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text default public.op_email(),
  check (moneda = 'USD' or tc > 0)
);
create trigger op_costos_tocar before update on public.op_costos for each row execute function public.op_tocar();
create index op_costos_fecha on public.op_costos (proyecto_id, fecha);

-- Un pago por certificado y beneficiario: Aequora, un Company Man o la retención del exterior de un Company Man.
-- importe_usd null = el que calcula la app.
create table public.op_pagos (
  id uuid primary key default gen_random_uuid(),
  proyecto_id uuid not null references public.op_proyectos (id) on delete cascade,
  certificado_id uuid not null references public.op_certificados (id) on delete cascade,
  beneficiario text not null check (beneficiario in ('aequora', 'persona', 'retencion')),
  persona_id uuid references public.op_personal (id) on delete restrict,
  importe_usd numeric(14, 2),
  fecha_estimada date,
  fecha_pago date,
  notas text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text default public.op_email(),
  check ((beneficiario = 'aequora') = (persona_id is null))
);
create trigger op_pagos_tocar before update on public.op_pagos for each row execute function public.op_tocar();
create unique index op_pagos_unico on public.op_pagos (certificado_id, beneficiario, coalesce(persona_id, '00000000-0000-0000-0000-000000000000'::uuid));

do $$
declare t text;
begin
  foreach t in array array['op_costos', 'op_pagos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('create policy "%s: editar" on public.%I for all to authenticated using (public.op_puede_editar()) with check (public.op_puede_editar())', t, t);
  end loop;
end $$;
