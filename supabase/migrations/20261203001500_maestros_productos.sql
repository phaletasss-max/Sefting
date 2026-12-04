-- Alta y edición de productos y servicios desde el sistema.
-- Igual que en el ERP anterior, los servicios viven en public.productos con tipo = 'servicio'
-- para que ventas, cotizaciones y reportes sigan siendo mixtos.

alter table public.productos
  add column sku text check (sku is null or sku ~ '^[A-Z0-9._-]{1,40}$'),
  add column codigo_barras text check (codigo_barras is null or codigo_barras ~ '^[0-9A-Za-z-]{1,40}$'),
  add column creado_en timestamptz,
  add column actualizado_en timestamptz;

create unique index productos_sku_unico on public.productos (sku) where sku is not null;
create unique index productos_codigo_barras_unico on public.productos (codigo_barras) where codigo_barras is not null;

create function public.listar_productos_erp(p_tipo text, p_termino text, p_limite int, p_desde int)
returns table (
  id text, nombre text, categoria text, marca text, descripcion text, unidad text, tipo text,
  activo boolean, costo numeric, precio_minorista numeric, sku text, codigo_barras text, total bigint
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
      count(*) over ()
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

create function public.guardar_producto_erp(
  p_id text, p_tipo text, p_nombre text, p_categoria text, p_marca text, p_descripcion text,
  p_unidad text, p_sku text, p_codigo_barras text, p_costo numeric, p_precio numeric, p_activo boolean
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_actual public.productos;
  v_nuevo public.productos;
  v_nombre text := btrim(p_nombre);
  v_categoria text := coalesce(nullif(btrim(p_categoria), ''), 'General');
  v_marca text := coalesce(btrim(p_marca), '');
  v_descripcion text := coalesce(btrim(p_descripcion), '');
  v_unidad text := upper(coalesce(nullif(btrim(p_unidad), ''), case when p_tipo = 'servicio' then 'SERV' else 'UND' end));
  v_sku text := nullif(upper(btrim(p_sku)), '');
  v_codigo text := nullif(btrim(p_codigo_barras), '');
  v_slug text;
  v_choque text;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or length(p_id) not between 1 and 250 or coalesce(p_tipo, '') not in ('almacenable', 'servicio')
     or p_activo is null
     or coalesce(length(v_nombre), 0) not between 2 and 120 or length(v_categoria) > 60
     or length(v_marca) > 60 or length(v_descripcion) > 500 or length(v_unidad) > 12
     or (v_sku is not null and v_sku !~ '^[A-Z0-9._-]{1,40}$')
     or (v_codigo is not null and v_codigo !~ '^[0-9A-Za-z-]{1,40}$')
     or (p_costo is not null and (p_costo < 0 or p_costo > 99999999.99 or scale(p_costo) > 2))
     or (p_precio is not null and (p_precio < 0 or p_precio > 99999999.99 or scale(p_precio) > 2)) then
    raise exception 'Datos del producto inválidos' using errcode = '22023';
  end if;

  select p.nombre into v_choque from public.productos p
    where p.legacy_id <> p_id and ((v_sku is not null and p.sku = v_sku)
      or (v_codigo is not null and p.codigo_barras = v_codigo))
    limit 1;
  if found then
    raise exception 'El SKU o código de barras ya pertenece a "%"', v_choque using errcode = '23505';
  end if;

  select * into v_actual from public.productos where legacy_id = p_id for update;
  if found then
    if v_actual.tipo <> p_tipo then
      raise exception 'No se puede cambiar el tipo de un artículo existente' using errcode = '22023';
    end if;
    update public.productos set nombre = v_nombre, categoria = v_categoria, marca = v_marca,
      descripcion = v_descripcion, unidad = v_unidad, sku = v_sku, codigo_barras = v_codigo,
      costo = p_costo, precio_minorista = p_precio, activo = p_activo, actualizado_en = now()
    where legacy_id = p_id returning * into v_nuevo;
    if to_jsonb(v_actual) - 'actualizado_en' is distinct from to_jsonb(v_nuevo) - 'actualizado_en' then
      insert into public.auditoria(actor_id, tabla, registro_id, operacion, antes, despues)
      values (auth.uid(), 'productos', md5(p_id)::uuid, 'UPDATE', to_jsonb(v_actual), to_jsonb(v_nuevo));
    end if;
    return p_id;
  end if;

  if p_id !~ '^prd-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Identificador de alta inválido' using errcode = '22023';
  end if;
  if p_tipo = 'almacenable' then
    v_slug := btrim(regexp_replace(lower(translate(v_nombre, 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunaeiouun')),
      '[^a-z0-9]+', '-', 'g'), '-');
    v_slug := left(coalesce(nullif(v_slug, ''), 'producto'), 80);
    v_slug := btrim(v_slug, '-') || '-' || substr(md5(p_id), 1, 6);
  end if;
  insert into public.productos(legacy_id, slug, nombre, categoria, marca, descripcion, unidad, tipo, activo,
    costo, precio_minorista, sku, codigo_barras, creado_en, actualizado_en)
  values (p_id, v_slug, v_nombre, v_categoria, v_marca, v_descripcion, v_unidad, p_tipo, p_activo,
    p_costo, p_precio, v_sku, v_codigo, now(), now())
  returning * into v_nuevo;
  insert into public.auditoria(actor_id, tabla, registro_id, operacion, antes, despues)
  values (auth.uid(), 'productos', md5(p_id)::uuid, 'INSERT', null, to_jsonb(v_nuevo));
  return p_id;
end $$;

revoke all on function public.listar_productos_erp(text, text, int, int),
  public.guardar_producto_erp(text, text, text, text, text, text, text, text, text, numeric, numeric, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.listar_productos_erp(text, text, int, int),
  public.guardar_producto_erp(text, text, text, text, text, text, text, text, text, numeric, numeric, boolean)
  to authenticated;

-- El diagnóstico informa si este módulo está aplicado.
create or replace function public.diagnostico_erp() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'clientes', to_regclass('public.clientes') is not null and exists (
      select 1 from pg_catalog.pg_attribute where attrelid = to_regclass('public.clientes')
        and attname = 'documento_normalizado' and not attisdropped
    ),
    'taller', to_regprocedure('public.ingresar_visita(jsonb)') is not null
      and to_regprocedure('public.avanzar_visita(jsonb)') is not null,
    'mantenimiento', to_regprocedure('public.programar_mantenimiento_vehiculo(uuid,uuid,text,integer,date)') is not null,
    'ventas', to_regclass('public.resumen_ventas_taller') is not null
      and to_regprocedure('public.crear_venta_taller(uuid,jsonb)') is not null
      and to_regprocedure('public.registrar_cobro_taller(uuid,uuid,numeric,text,text)') is not null,
    'inventario', to_regclass('public.movimientos_stock_erp') is not null
      and to_regprocedure('public.kardex_stock_erp(text,text,integer)') is not null,
    'repuestos_taller', exists (
      select 1 from pg_catalog.pg_constraint
      where conrelid = to_regclass('public.ventas_taller_items')
        and conname = 'ventas_taller_items_origen_repuesto'
    ),
    'mostrador', to_regprocedure('public.crear_venta_mostrador(uuid,uuid,jsonb)') is not null,
    'devoluciones', to_regprocedure('public.devolver_venta_mostrador(uuid,text,jsonb)') is not null,
    'compras', to_regprocedure('public.recibir_compra_erp(uuid,text,date)') is not null
      and to_regprocedure('public.pagar_compra_erp(uuid,uuid,numeric,text,text)') is not null,
    'caja', to_regclass('public.resumen_turnos_caja') is not null
      and to_regprocedure('public.cerrar_turno_caja(uuid,numeric)') is not null
      and exists (
        select 1 from pg_catalog.pg_attribute where attrelid = to_regclass('public.pagos_proveedor_erp')
          and attname = 'movimiento_caja_id' and not attisdropped
      ),
    'reportes', to_regclass('public.resultados_mensuales') is not null
      and to_regprocedure('public.indicadores_ventas_taller()') is not null,
    'documentos_internos', to_regclass('public.documentos_servicio') is not null
      and to_regprocedure('public.registrar_documento_servicio(uuid,uuid,text,text,text,text,numeric,numeric)') is not null,
    'catalogo', to_regprocedure('public.listar_productos_erp(text,text,integer,integer)') is not null
      and to_regprocedure('public.guardar_producto_erp(text,text,text,text,text,text,text,text,text,numeric,numeric,boolean)') is not null
  );
end $$;
