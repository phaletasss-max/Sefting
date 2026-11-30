create table public.solicitudes_cita (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  telefono text not null,
  placa text not null,
  servicio text not null,
  fecha date not null,
  mensaje text not null default '',
  creado_en timestamptz not null default now()
);

alter table public.solicitudes_cita enable row level security;
revoke all on public.solicitudes_cita from anon, authenticated;
grant insert on public.solicitudes_cita to service_role;
