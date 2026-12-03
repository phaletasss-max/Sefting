create table public.historial_mantenimientos_legacy (
  legacy_id text primary key,
  codigo text not null,
  fecha timestamptz not null,
  vehiculo_id uuid references public.vehiculos(id),
  descripcion text not null check (btrim(descripcion) <> ''),
  kilometraje integer check (kilometraje >= 0),
  proximo_km integer check (proximo_km >= 0),
  proxima_fecha date,
  estado_origen text not null
);
create index historial_mantenimientos_legacy_vehiculo
  on public.historial_mantenimientos_legacy (vehiculo_id, fecha desc);
alter table public.historial_mantenimientos_legacy enable row level security;
revoke all on public.historial_mantenimientos_legacy from public, anon, authenticated, service_role;
grant select on public.historial_mantenimientos_legacy to authenticated;
create policy historial_mantenimientos_legacy_lectura on public.historial_mantenimientos_legacy
  for select to authenticated using ((select privado.rol_sistema()) in ('admin','vendedor','caja'));
