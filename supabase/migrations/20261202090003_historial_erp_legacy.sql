create table public.historial_erp_legacy (
  tipo text not null check (tipo in ('cotizacion', 'venta')),
  legacy_id text not null,
  codigo text not null check (btrim(codigo) <> ''),
  fecha timestamptz not null,
  estado_origen text not null check (btrim(estado_origen) <> ''),
  cliente_id uuid references public.clientes(id),
  vehiculo_id uuid references public.vehiculos(id),
  moneda text not null default 'PEN' check (moneda = 'PEN'),
  total numeric(14,2) not null check (total >= 0),
  primary key (tipo, legacy_id),
  foreign key (vehiculo_id, cliente_id) references public.vehiculos(id, cliente_id),
  check (vehiculo_id is null or cliente_id is not null)
);
create index historial_erp_legacy_fecha on public.historial_erp_legacy (fecha desc);
create index historial_erp_legacy_vehiculo_fecha
  on public.historial_erp_legacy (vehiculo_id, fecha desc) where vehiculo_id is not null;
alter table public.historial_erp_legacy enable row level security;
revoke all on public.historial_erp_legacy from public, anon, authenticated, service_role;
grant select on public.historial_erp_legacy to authenticated;
create policy historial_erp_legacy_lectura on public.historial_erp_legacy
  for select to authenticated using ((select privado.rol_sistema()) in ('admin','vendedor','caja'));
