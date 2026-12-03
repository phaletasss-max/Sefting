create table public.resultados_mensuales (
  id uuid primary key default gen_random_uuid(),
  mes date not null unique check (extract(day from mes) = 1),
  ventas_netas numeric(14,2) not null check (ventas_netas between 0 and 999999999999.99),
  costo_ventas numeric(14,2) not null check (costo_ventas between 0 and 999999999999.99),
  gastos_operativos numeric(14,2) not null check (gastos_operativos between 0 and 999999999999.99),
  resultado_operativo numeric(15,2) generated always as (ventas_netas - costo_ventas - gastos_operativos) stored
);

alter table public.resultados_mensuales enable row level security;
revoke all on public.resultados_mensuales from public, anon, authenticated;
grant select, insert, update on public.resultados_mensuales to authenticated;
create policy resultados_mensuales_admin on public.resultados_mensuales
  for all to authenticated
  using ((select privado.rol_sistema()) = 'admin')
  with check ((select privado.rol_sistema()) = 'admin');

create trigger auditoria_resultados_mensuales
  after insert or update on public.resultados_mensuales
  for each row execute function privado.registrar_auditoria();
