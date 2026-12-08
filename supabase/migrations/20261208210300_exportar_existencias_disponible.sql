-- Corrección · El Excel de existencias trae físico, reservado y disponible, como la pantalla.
--
-- exportar_existencias_erp devolvía una sola cantidad, calculada con existencias más
-- stock_operativo_saldos: las tablas de antes del kardex, que desde PT-01.2 (saldo inicial) ya no
-- se actualizan. La pantalla de Existencias (existencias_disponibles_erp) lee saldos_stock_erp en
-- los almacenes operativos y resta lo reservado. Ahora el Excel usa ese mismo cálculo y la misma
-- búsqueda (código, nombre o marca), y devuelve las tres columnas. Cambia el tipo de retorno: se
-- recrea. Conserva el permiso inventario.ver (incluye al rol de almacén), el límite de 80
-- caracteres en la búsqueda y el tope de 20 001 filas.

drop function if exists public.exportar_existencias_erp(text);

-- public.exportar_existencias_erp: última versión en 20261207100300_rol_almacen.sql; cambian la fuente y las columnas.
create function public.exportar_existencias_erp(p_termino text)
returns table(codigo text, nombre text, categoria text, marca text, unidad text,
  fisico numeric, reservado numeric, disponible numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_permiso('inventario.ver');
  if coalesce(length(p_termino), 0) > 80 then
    raise exception 'La búsqueda tiene hasta 80 caracteres' using errcode = '22023';
  end if;
  return query
  -- Mismo cálculo que public.existencias_disponibles_erp (20261208210000), sin paginar.
  select p.legacy_id, p.nombre, p.categoria, p.marca, p.unidad, x.fisico, x.reservado, x.fisico - x.reservado
  from public.productos p
  cross join lateral (
    select coalesce((select sum(s.cantidad) from public.saldos_stock_erp s
        where s.producto_id = p.legacy_id and s.almacen in (select a.id from privado.almacenes_stock_erp() a)), 0)
        as fisico,
      coalesce((select sum(r.cantidad - r.consumida) from public.reservas_stock_erp r
        where r.producto_id = p.legacy_id and r.estado = 'activa'), 0) as reservado
  ) x
  where p.tipo = 'almacenable' and length(trim(p.nombre)) > 0
    and (coalesce(trim(p_termino), '') = ''
      or strpos(lower(p.legacy_id), lower(trim(p_termino))) > 0
      or strpos(lower(p.nombre), lower(trim(p_termino))) > 0
      or strpos(lower(p.marca), lower(trim(p_termino))) > 0)
  order by p.nombre, p.legacy_id
  limit 20001;
end $$;

revoke all on function public.exportar_existencias_erp(text) from public, anon, service_role;
grant execute on function public.exportar_existencias_erp(text) to authenticated;
