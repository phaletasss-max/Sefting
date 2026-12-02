create index if not exists visitas_reporte_ingreso on public.visitas (ingreso);
create index if not exists visitas_reporte_salida on public.visitas (salida) where salida is not null;
create index if not exists cotizaciones_reporte_creada on public.cotizaciones (creada);

create function public.resumen_mensual_erp(p_mes date default null)
returns table (
  mes date, ingresos bigint, entregas bigint, cotizaciones_nuevas bigint,
  borradores bigint, cotizaciones_historicas bigint, ventas_historicas bigint,
  ventas_anuladas bigint, importe_historico numeric
)
language sql stable security invoker set search_path = '' as $$
  with corte as (
    select date_trunc('month', coalesce(p_mes, (now() at time zone 'America/Lima')::date)::timestamp) as ultimo
  ),
  meses as (
    select inicio::date as mes,
      inicio at time zone 'America/Lima' as desde,
      (inicio + interval '1 month') at time zone 'America/Lima' as hasta
    from corte cross join lateral generate_series(ultimo - interval '5 months', ultimo, interval '1 month') as g(inicio)
  )
  select m.mes,
    (select count(*) from public.visitas v where v.ingreso >= m.desde and v.ingreso < m.hasta),
    (select count(*) from public.visitas v where v.estado = 'entregado' and v.salida >= m.desde and v.salida < m.hasta),
    q.registradas, q.borradores, h.cotizaciones, h.ventas, h.anuladas, h.importe
  from meses m
  cross join lateral (
    select count(*) as registradas, count(*) filter (where c.estado = 'borrador') as borradores
    from public.cotizaciones c where c.creada >= m.desde and c.creada < m.hasta
  ) q
  cross join lateral (
    select count(*) filter (where d.tipo = 'cotizacion') as cotizaciones,
      count(*) filter (where d.tipo = 'venta' and d.estado_origen <> 'anulada') as ventas,
      count(*) filter (where d.tipo = 'venta' and d.estado_origen = 'anulada') as anuladas,
      coalesce(sum(d.total) filter (where d.tipo = 'venta' and d.estado_origen <> 'anulada'), 0) as importe
    from public.historial_erp_legacy d where d.fecha >= m.desde and d.fecha < m.hasta
  ) h
  where (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
  order by m.mes;
$$;
revoke all on function public.resumen_mensual_erp(date) from public, anon, authenticated, service_role;
grant execute on function public.resumen_mensual_erp(date) to authenticated;
