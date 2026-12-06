-- PT-04.3 · Físico, reservado y disponible en las pantallas.
--   · Inventario: existencias_disponibles_erp suma por repuesto el físico (kardex), lo reservado y el
--     disponible. consultar_existencias_sistema se conserva tal cual para la exportación.
--   · Venta de mostrador: buscar_productos_mostrador devuelve como «existencia» el disponible (lo que se
--     puede vender) y agrega el físico y lo reservado. Solo lista lo que tiene disponible.
--   · Cotización: stock_disponible_erp da, por repuesto y almacén, el físico, lo reservado y el
--     disponible.
-- Nada de esto cambia el kardex ni muestra costos.

create function public.existencias_disponibles_erp(p_termino text, p_pagina integer)
returns table(producto_id text, nombre text, categoria text, marca text, unidad text,
  fisico numeric, reservado numeric, disponible numeric)
language sql stable security definer set search_path = '' as $$
  select p.legacy_id, p.nombre, p.categoria, p.marca, p.unidad, x.fisico, x.reservado, x.fisico - x.reservado
  from public.productos p
  cross join lateral (
    select coalesce((select sum(s.cantidad) from public.saldos_stock_erp s
        where s.producto_id = p.legacy_id and s.almacen in (select a.id from privado.almacenes_stock_erp() a)), 0)
        as fisico,
      coalesce((select sum(r.cantidad - r.consumida) from public.reservas_stock_erp r
        where r.producto_id = p.legacy_id and r.estado = 'activa'), 0) as reservado
  ) x
  where (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
    and p.tipo = 'almacenable' and length(trim(p.nombre)) > 0
    and coalesce(length(p_termino), 0) <= 80
    and (coalesce(trim(p_termino), '') = ''
      or strpos(lower(p.legacy_id), lower(trim(p_termino))) > 0
      or strpos(lower(p.nombre), lower(trim(p_termino))) > 0
      or strpos(lower(p.marca), lower(trim(p_termino))) > 0)
  order by p.nombre, p.legacy_id
  limit 26 offset ((greatest(1, least(coalesce(p_pagina, 1), 1000)) - 1) * 25);
$$;

-- Físico, reservado y disponible de hasta 100 repuestos, por almacén operativo con saldo o reserva.
create function public.stock_disponible_erp(p_productos text[])
returns table(producto_id text, almacen text, almacen_nombre text, fisico numeric, reservado numeric,
  disponible numeric)
language sql stable security definer set search_path = '' as $$
  with pedidos as (
    select distinct u.id from unnest(p_productos[1:100]) u(id) where u.id is not null
  )
  select q.id, a.codigo, a.nombre, coalesce(s.cantidad, 0), privado.reservado_stock_erp(q.id, a.codigo),
    coalesce(s.cantidad, 0) - privado.reservado_stock_erp(q.id, a.codigo)
  from pedidos q
  cross join public.almacenes a
  left join public.saldos_stock_erp s on s.producto_id = q.id and s.almacen = a.codigo
  where (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
    and a.activo and not a.virtual
    and (coalesce(s.cantidad, 0) <> 0 or privado.reservado_stock_erp(q.id, a.codigo) <> 0)
  order by q.id, a.nombre, a.codigo;
$$;

-- Mostrador: lo que se puede vender es el disponible (cambia el tipo de retorno: se recrea).
drop function public.buscar_productos_mostrador(text);
create function public.buscar_productos_mostrador(p_termino text)
returns table(producto_id text, nombre text, unidad text, almacen text, existencia numeric, precio numeric,
  fisico numeric, reservado numeric)
language sql stable security definer set search_path = '' as $$
  select s.producto_id, s.nombre, s.unidad, s.almacen, s.existencia - r.reservado, s.precio,
    s.existencia, r.reservado
  from privado.buscar_stock_erp(p_termino, true) s
  cross join lateral (select privado.reservado_stock_erp(s.producto_id, s.almacen) as reservado) r
  where (select privado.rol_sistema()) in ('admin', 'vendedor')
    and s.existencia - r.reservado >= 0.001;
$$;

revoke all on function public.existencias_disponibles_erp(text, integer), public.stock_disponible_erp(text[]),
  public.buscar_productos_mostrador(text)
  from public, anon, authenticated, service_role;
grant execute on function public.existencias_disponibles_erp(text, integer), public.stock_disponible_erp(text[]),
  public.buscar_productos_mostrador(text)
  to authenticated;
