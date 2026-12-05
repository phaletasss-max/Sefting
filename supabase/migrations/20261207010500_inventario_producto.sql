-- PT-02.1 · Datos de inventario del producto: unidad SUNAT (catálogo 03), stock mínimo y máximo,
-- ubicación en almacén y si admite stock negativo (por defecto no).

create function privado.unidad_sunat_valida(p_unidad text) returns boolean
language sql immutable set search_path = '' as $$
  select p_unidad = any(array['NIU','ZZ','GLL','LTR','MLT','KGM','GRM','MTR','CMT','MTK','MTQ',
    'BX','PK','SET','KT','PR','DZN'])
$$;

alter table public.productos
  add column unidad_sunat text check (unidad_sunat is null or unidad_sunat = any(array['NIU','ZZ','GLL','LTR',
    'MLT','KGM','GRM','MTR','CMT','MTK','MTQ','BX','PK','SET','KT','PR','DZN'])),
  add column stock_minimo numeric(14,4) check (stock_minimo >= 0),
  add column stock_maximo numeric(14,4) check (stock_maximo >= 0),
  add column ubicacion text check (length(ubicacion) <= 60),
  -- Admite null: el importador del sistema anterior completa con null las columnas que no trae (= no).
  add column permite_negativo boolean default false,
  add constraint productos_stock_minimo_maximo check (
    stock_minimo is null or stock_maximo is null or stock_minimo <= stock_maximo
  );

-- Unidad SUNAT inicial a partir de la unidad libre importada.
update public.productos set unidad_sunat = case
  when tipo = 'servicio' then 'ZZ'
  when upper(btrim(unidad)) in ('GL', 'GLN', 'GAL', 'GALON', 'GALÓN') then 'GLL'
  when upper(btrim(unidad)) in ('L', 'LT', 'LTS', 'LTR', 'LITRO', 'LITROS') then 'LTR'
  when upper(btrim(unidad)) in ('ML', 'MLT') then 'MLT'
  when upper(btrim(unidad)) in ('KG', 'KGS', 'KGM', 'KILO', 'KILOS') then 'KGM'
  when upper(btrim(unidad)) in ('G', 'GR', 'GRM', 'GRAMO', 'GRAMOS') then 'GRM'
  when upper(btrim(unidad)) in ('M', 'MT', 'MTS', 'MTR', 'METRO', 'METROS') then 'MTR'
  when upper(btrim(unidad)) in ('JGO', 'JUEGO', 'SET', 'KIT') then 'SET'
  when upper(btrim(unidad)) in ('PAR', 'PR') then 'PR'
  when upper(btrim(unidad)) in ('CJ', 'CAJA', 'BX') then 'BX'
  else 'NIU'
end;

drop function public.listar_productos_erp(text, text, int, int);
create function public.listar_productos_erp(p_tipo text, p_termino text, p_limite int, p_desde int)
returns table (
  id text, nombre text, categoria text, marca text, descripcion text, unidad text, tipo text,
  activo boolean, costo numeric, precio_minorista numeric, sku text, codigo_barras text, total bigint,
  unidad_sunat text, stock_minimo numeric, stock_maximo numeric, ubicacion text, permite_negativo boolean
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_rol text := privado.rol_sistema();
  v_termino text := nullif(btrim(p_termino), '');
begin
  if coalesce(v_rol, '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_tipo, '') not in ('almacenable', 'servicio') or length(v_termino) > 80
     or p_limite not between 1 and 100 or p_desde not between 0 and 1000000 then
    raise exception 'Consulta inválida' using errcode = '22023';
  end if;
  return query
    select p.legacy_id, p.nombre, p.categoria, p.marca, p.descripcion, p.unidad, p.tipo, p.activo,
      case when v_rol = 'admin' then p.costo end, p.precio_minorista, p.sku, p.codigo_barras,
      count(*) over (), p.unidad_sunat, p.stock_minimo, p.stock_maximo, p.ubicacion, coalesce(p.permite_negativo, false)
    from public.productos p
    where p.tipo = p_tipo
      and (v_termino is null
        or p.nombre ilike '%' || v_termino || '%'
        or p.marca ilike '%' || v_termino || '%'
        or p.categoria ilike '%' || v_termino || '%'
        or p.sku = upper(v_termino)
        or p.codigo_barras = v_termino)
    order by p.activo desc, p.nombre, p.legacy_id
    limit p_limite offset p_desde;
end $$;

-- Guardado completo del maestro: los datos generales (función existente) y los de inventario.
create function public.guardar_producto_erp(
  p_id text, p_tipo text, p_nombre text, p_categoria text, p_marca text, p_descripcion text,
  p_unidad text, p_sku text, p_codigo_barras text, p_costo numeric, p_precio numeric, p_activo boolean,
  p_unidad_sunat text, p_stock_minimo numeric, p_stock_maximo numeric, p_ubicacion text,
  p_permite_negativo boolean
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_antes public.productos;
  v_despues public.productos;
  v_unidad text := upper(nullif(btrim(p_unidad_sunat), ''));
  v_ubicacion text := nullif(btrim(p_ubicacion), '');
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if v_unidad is null or not privado.unidad_sunat_valida(v_unidad) then
    raise exception 'Elige una unidad de medida SUNAT del catálogo' using errcode = '22023';
  end if;
  if (p_stock_minimo is not null and (p_stock_minimo < 0 or p_stock_minimo > 9999999999 or scale(p_stock_minimo) > 4))
     or (p_stock_maximo is not null and (p_stock_maximo < 0 or p_stock_maximo > 9999999999 or scale(p_stock_maximo) > 4)) then
    raise exception 'El stock mínimo y máximo deben ser cantidades positivas' using errcode = '22023';
  end if;
  if p_stock_minimo > p_stock_maximo then
    raise exception 'El stock mínimo no puede ser mayor que el máximo' using errcode = '22023';
  end if;
  if length(v_ubicacion) > 60 then
    raise exception 'La ubicación admite hasta 60 caracteres' using errcode = '22023';
  end if;
  if p_tipo = 'servicio' and (p_stock_minimo is not null or p_stock_maximo is not null
    or v_ubicacion is not null or coalesce(p_permite_negativo, false)) then
    raise exception 'Un servicio no lleva stock ni ubicación' using errcode = '22023';
  end if;

  perform public.guardar_producto_erp(p_id, p_tipo, p_nombre, p_categoria, p_marca, p_descripcion,
    p_unidad, p_sku, p_codigo_barras, p_costo, p_precio, p_activo);

  select * into strict v_antes from public.productos where legacy_id = p_id for update;
  update public.productos set unidad_sunat = v_unidad, stock_minimo = p_stock_minimo,
    stock_maximo = p_stock_maximo, ubicacion = v_ubicacion,
    permite_negativo = coalesce(p_permite_negativo, false)
  where legacy_id = p_id returning * into v_despues;
  if to_jsonb(v_antes) is distinct from to_jsonb(v_despues) then
    -- Un alta queda en una sola fila de auditoría, con sus datos de inventario.
    update public.auditoria a set despues = to_jsonb(v_despues)
    where a.tabla = 'productos' and a.registro_id = md5(p_id)::uuid and a.operacion = 'INSERT'
      and a.fecha = now();
    if found then return p_id; end if;
    insert into public.auditoria(actor_id, tabla, registro_id, operacion, antes, despues)
    values (auth.uid(), 'productos', md5(p_id)::uuid, 'UPDATE', to_jsonb(v_antes), to_jsonb(v_despues));
  end if;
  return p_id;
end $$;

revoke all on function privado.unidad_sunat_valida(text),
  public.listar_productos_erp(text, text, int, int),
  public.guardar_producto_erp(text, text, text, text, text, text, text, text, text, numeric, numeric, boolean,
    text, numeric, numeric, text, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.listar_productos_erp(text, text, int, int),
  public.guardar_producto_erp(text, text, text, text, text, text, text, text, text, numeric, numeric, boolean,
    text, numeric, numeric, text, boolean)
  to authenticated;
