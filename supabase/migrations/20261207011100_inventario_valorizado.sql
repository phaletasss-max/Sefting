-- PT-07.4 · Inventario valorizado a una fecha: cantidad, costo promedio y valor por producto y
-- almacén, tomados del último movimiento del kardex hasta el fin de ese día (hora de Lima).
-- Muestra costos: solo administración.

create function privado.inventario_valorizado_erp(p_fecha date)
returns table(producto_id text, almacen text, cantidad numeric, costo_promedio numeric, valor numeric)
language sql stable set search_path = '' as $$
  select distinct on (m.producto_id, m.almacen) m.producto_id, m.almacen, m.saldo_cantidad,
    m.costo_promedio, m.saldo_valor
  from public.movimientos_stock_erp m
  where m.fecha < (p_fecha + 1)::timestamp at time zone 'America/Lima'
  order by m.producto_id, m.almacen, m.fecha desc, m.secuencia desc;
$$;

create function public.inventario_valorizado_erp(p_fecha date)
returns table(producto_id text, nombre text, unidad text, unidad_sunat text, almacen text,
  cantidad numeric, costo_promedio numeric, valor numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_fecha is null or not isfinite(p_fecha) or p_fecha > (now() at time zone 'America/Lima')::date then
    raise exception 'Elige una fecha que no sea futura' using errcode = '22023';
  end if;
  return query
    select i.producto_id, p.nombre, p.unidad, p.unidad_sunat, i.almacen, i.cantidad, i.costo_promedio, i.valor
    from privado.inventario_valorizado_erp(p_fecha) i
    join public.productos p on p.legacy_id = i.producto_id
    where i.cantidad <> 0 or i.valor <> 0
    order by p.nombre, i.producto_id, i.almacen;
end $$;

-- El diagnóstico compara el inventario valorizado de hoy con el saldo del kardex.
create or replace function public.diagnostico_inventario_erp() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return (
    with sumas as (
      select m.producto_id, m.almacen, sum(m.variacion) as cantidad,
        sum(case when m.variacion > 0 then m.costo_total else -m.costo_total end) as valor
      from public.movimientos_stock_erp m group by m.producto_id, m.almacen
    ),
    diferencias as (
      select coalesce(s.producto_id, x.producto_id) as producto_id, coalesce(s.almacen, x.almacen) as almacen,
        coalesce(s.cantidad, 0) as movimientos, coalesce(x.cantidad, 0) as saldo,
        coalesce(s.valor, 0) as valor_movimientos, coalesce(x.valor, 0) as valor_saldo
      from sumas s full join public.saldos_stock_erp x on x.producto_id = s.producto_id and x.almacen = s.almacen
    ),
    sin_costo as (
      select p.legacy_id, p.nombre from public.productos p
      where p.tipo = 'almacenable' and coalesce(p.costo, 0) = 0
        and exists (select 1 from public.saldos_stock_erp s where s.producto_id = p.legacy_id and s.cantidad <> 0)
    ),
    inventario as (
      select coalesce(sum(i.valor), 0) as valor
      from privado.inventario_valorizado_erp((now() at time zone 'America/Lima')::date) i
    )
    select jsonb_build_object(
      'stock_cuadra', not exists (select 1 from diferencias where movimientos <> saldo),
      'valor_cuadra', not exists (select 1 from diferencias where valor_movimientos <> valor_saldo),
      'inventario_cuadra', (select valor from inventario) = (select coalesce(sum(valor), 0) from public.saldos_stock_erp),
      'inventario_valor', (select valor from inventario),
      'movimientos_sin_costo', (select count(*) from public.movimientos_stock_erp where costo_unitario is null),
      'lineas_venta_sin_costo', (select count(*) from public.costos_venta_erp c
        join public.ventas_taller v on v.id = c.venta_id
        where c.costo_unitario is null and v.anulada is null),
      'productos_sin_costo', (select count(*) from sin_costo),
      'productos_sin_costo_muestra', coalesce((select jsonb_agg(jsonb_build_object('id', legacy_id, 'nombre', nombre)
        order by nombre) from (select * from sin_costo order by nombre limit 20) t), '[]'::jsonb),
      'saldo_inicial', (select count(*) from public.movimientos_stock_erp where tipo = 'saldo_inicial')
    )
  );
end $$;

revoke all on function privado.inventario_valorizado_erp(date), public.inventario_valorizado_erp(date),
  public.diagnostico_inventario_erp()
  from public, anon, authenticated, service_role;
grant execute on function public.inventario_valorizado_erp(date), public.diagnostico_inventario_erp()
  to authenticated;
