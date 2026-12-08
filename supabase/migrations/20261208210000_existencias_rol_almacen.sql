-- Corrección · El rol de almacén ve vacía la pantalla de Existencias.
--
-- PT-31.1 (20261207100300_rol_almacen.sql) pasó las lecturas de stock a la acción inventario.ver,
-- pero existencias_disponibles_erp (la consulta de la pantalla de Existencias, PT-04.3) quedó con
-- la lista fija admin, vendedor y caja: el almacenero entraba y no veía ningún repuesto.
-- Ahora pasa también quien tiene inventario.ver, como privado.buscar_stock_erp, y conserva los
-- roles de siempre. Mecánico sigue sin filas. La función no devuelve costos ni precios.

-- public.existencias_disponibles_erp: última versión en 20261207090200_stock_disponible.sql; solo cambia la verificación de rol.
create or replace function public.existencias_disponibles_erp(p_termino text, p_pagina integer)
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
  where ((select privado.rol_sistema()) in ('admin', 'vendedor', 'caja') or (select privado.puede('inventario.ver')))
    and p.tipo = 'almacenable' and length(trim(p.nombre)) > 0
    and coalesce(length(p_termino), 0) <= 80
    and (coalesce(trim(p_termino), '') = ''
      or strpos(lower(p.legacy_id), lower(trim(p_termino))) > 0
      or strpos(lower(p.nombre), lower(trim(p_termino))) > 0
      or strpos(lower(p.marca), lower(trim(p_termino))) > 0)
  order by p.nombre, p.legacy_id
  limit 26 offset ((greatest(1, least(coalesce(p_pagina, 1), 1000)) - 1) * 25);
$$;

revoke all on function public.existencias_disponibles_erp(text, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.existencias_disponibles_erp(text, integer) to authenticated;
