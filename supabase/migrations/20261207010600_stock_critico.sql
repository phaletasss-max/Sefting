-- PT-02.4 · Alertas de stock mínimo: productos con disponible ≤ mínimo y la compra sugerida
-- (máximo − disponible; sin máximo, hasta el mínimo). Disponible = saldo físico del kardex en todos
-- los almacenes (las reservas llegan con PT-04). Sugiere el almacén con más saldo del repuesto.
create function public.stock_critico_erp()
returns table(
  producto_id text, nombre text, unidad text, ubicacion text, disponible numeric,
  stock_minimo numeric, stock_maximo numeric, sugerido numeric, almacen text, costo_referencia numeric
)
language sql stable security definer set search_path = '' as $$
  with saldos as (
    select s.producto_id, sum(s.cantidad) as disponible from public.saldos_stock_erp s group by s.producto_id
  )
  select p.legacy_id, p.nombre, p.unidad, p.ubicacion, coalesce(s.disponible, 0), p.stock_minimo, p.stock_maximo,
    greatest(coalesce(p.stock_maximo, p.stock_minimo) - coalesce(s.disponible, 0), 0),
    coalesce((select x.almacen from public.saldos_stock_erp x where x.producto_id = p.legacy_id
      order by x.cantidad desc, x.almacen limit 1), (select a.id from privado.almacenes_stock_erp() a order by a.id limit 1)),
    -- El costo de referencia solo lo ve administración (para precargar la orden de compra).
    case when (select privado.rol_sistema()) = 'admin' then coalesce(
      round((select max(x.costo_promedio) filter (where x.cantidad > 0) from public.saldos_stock_erp x
        where x.producto_id = p.legacy_id), 2),
      round(p.costo, 2)) end
  from public.productos p
  left join saldos s on s.producto_id = p.legacy_id
  where (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
    and p.activo and p.tipo = 'almacenable' and p.stock_minimo is not null
    and coalesce(s.disponible, 0) <= p.stock_minimo
  order by (coalesce(s.disponible, 0) - p.stock_minimo), p.nombre, p.legacy_id
  limit 500;
$$;

revoke all on function public.stock_critico_erp() from public, anon, authenticated, service_role;
grant execute on function public.stock_critico_erp() to authenticated;
