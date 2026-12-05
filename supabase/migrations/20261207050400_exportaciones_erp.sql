-- PT-13.2 · Exportar a Excel existencias y kardex completos.
--
-- consultar_existencias_sistema y kardex_stock_erp devuelven páginas de 25 filas para la
-- pantalla; para el Excel se necesita todo lo filtrado de una vez. Estas funciones aplican
-- los mismos filtros y permisos (admin, vendedor y caja) y devuelven hasta 20 001 filas
-- (la ruta avisa si se llegó al límite de 20 000).

create function public.exportar_existencias_erp(p_termino text)
returns table(codigo text, nombre text, categoria text, marca text, unidad text, existencia numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(length(p_termino), 0) > 80 then
    raise exception 'La búsqueda tiene hasta 80 caracteres' using errcode = '22023';
  end if;
  return query
  select p.legacy_id, p.nombre, p.categoria, p.marca, p.unidad,
    coalesce((select sum(e.fisico) from public.existencias e where e.producto_legacy_id = p.legacy_id), 0)
      + coalesce((select sum(s.ajuste_neto) from public.stock_operativo_saldos s where s.producto_id = p.legacy_id), 0)
  from public.productos p
  where p.tipo = 'almacenable' and length(trim(p.nombre)) > 0
    and (coalesce(trim(p_termino), '') = ''
      or strpos(lower(p.nombre), lower(trim(p_termino))) > 0
      or strpos(lower(p.marca), lower(trim(p_termino))) > 0)
  order by p.nombre, p.legacy_id
  limit 20001;
end $$;

create function public.exportar_kardex_erp(p_termino text, p_almacen text)
returns table(producto text, unidad text, almacen text, variacion numeric, tipo text, referencia uuid,
  registrado timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(length(p_termino), 0) > 80 then
    raise exception 'La búsqueda tiene hasta 80 caracteres' using errcode = '22023';
  end if;
  return query
  select p.nombre, p.unidad, m.almacen, m.variacion, m.tipo, m.referencia, m.registrado
  from public.movimientos_stock_erp m join public.productos p on p.legacy_id = m.producto_id
  where (coalesce(p_almacen, '') = '' or m.almacen = p_almacen)
    and (coalesce(btrim(p_termino), '') = ''
      or strpos(lower(p.nombre), lower(btrim(p_termino))) > 0
      or strpos(lower(p.legacy_id), lower(btrim(p_termino))) > 0
      or m.referencia::text = btrim(p_termino))
  order by m.registrado desc, m.id desc
  limit 20001;
end $$;

revoke all on function public.exportar_existencias_erp(text) from public, anon, service_role;
revoke all on function public.exportar_kardex_erp(text, text) from public, anon, service_role;
grant execute on function public.exportar_existencias_erp(text) to authenticated;
grant execute on function public.exportar_kardex_erp(text, text) to authenticated;
