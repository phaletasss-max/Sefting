-- PT-31.1 · Rol de almacén.
--
-- Nuevo rol `almacen` para quien recibe mercadería, transfiere y cuenta stock, sin ver dinero:
-- ni caja, ni ventas, ni facturación, ni costos, ni precios de venta.
--
-- Qué puede hacer (matriz PT-12, editable por el administrador):
--   * inventario.ver (acción nueva): existencias, kardex en unidades, almacenes, transferencias,
--     conteos y el maestro de productos sin costo ni precio. Por defecto la tienen también
--     admin, vendedor y caja, que ya veían todo esto; mecánico, no (como antes).
--   * transferencia.enviar, transferencia.recibir, conteo.registrar y compra.recibir.
--   * compras_por_recibir_erp(): órdenes aprobadas pendientes de ingreso, con productos y
--     cantidades pero sin importes, para recibirlas sin ver la orden con costos.
-- Ajustes manuales, aprobación de conteos, anulaciones, compras, proveedores y productos siguen
-- siendo del administrador.
--
-- Lecturas que pasan a la matriz (solo cambia la verificación de rol, salvo donde se indica):
--   almacenes_stock_erp, kardex_stock_erp, consultar_existencias_sistema, stock_critico_erp,
--   listar_almacenes_erp, conteo_diferencias_erp, listar_productos_erp (además oculta el precio
--   de venta a los roles no comerciales), exportar_existencias_erp, exportar_kardex_erp,
--   privado.buscar_stock_erp (conserva además los roles de siempre porque la búsqueda de venta
--   también la usa) y las políticas de almacenes, transferencias y conteos.
-- transferencia_lineas_erp deja de exponer costo_unitario a la app (no lo usa ninguna pantalla):
-- el costo de una transferencia se ve solo en el kardex valorizado del administrador.

alter table public.perfiles drop constraint perfiles_rol_check;
alter table public.perfiles add constraint perfiles_rol_check
  check (rol in ('admin', 'vendedor', 'mecanico', 'caja', 'almacen'));

insert into public.roles_sistema (codigo, nombre, orden) values ('almacen', 'Almacén', 5);

insert into public.acciones_sistema (codigo, modulo, descripcion, conectada, orden) values
  ('inventario.ver', 'Inventario', 'Ver existencias, kardex, almacenes, transferencias, conteos y productos (sin costos)',
    true, 5);

-- Fila del rol nuevo para cada acción, y de cada rol para la acción nueva.
insert into public.permisos_rol (rol, accion, permitido)
select 'almacen', a.codigo,
  a.codigo in ('inventario.ver', 'transferencia.enviar', 'transferencia.recibir', 'conteo.registrar', 'compra.recibir')
from public.acciones_sistema a;
insert into public.permisos_rol (rol, accion, permitido)
select r.codigo, 'inventario.ver', r.codigo in ('admin', 'vendedor', 'caja')
from public.roles_sistema r where r.codigo <> 'almacen';

drop policy almacenes_lectura on public.almacenes;
create policy almacenes_lectura on public.almacenes for select to authenticated
  using ((select privado.puede('inventario.ver')));
drop policy transferencias_erp_lectura on public.transferencias_erp;
create policy transferencias_erp_lectura on public.transferencias_erp for select to authenticated
  using ((select privado.puede('inventario.ver')));
drop policy transferencia_lineas_erp_lectura on public.transferencia_lineas_erp;
create policy transferencia_lineas_erp_lectura on public.transferencia_lineas_erp for select to authenticated
  using ((select privado.puede('inventario.ver')));
drop policy conteos_erp_lectura on public.conteos_erp;
create policy conteos_erp_lectura on public.conteos_erp for select to authenticated
  using ((select privado.puede('inventario.ver')));
drop policy conteo_lineas_erp_lectura on public.conteo_lineas_erp;
create policy conteo_lineas_erp_lectura on public.conteo_lineas_erp for select to authenticated
  using ((select privado.puede('inventario.ver')));

revoke select on public.transferencia_lineas_erp from authenticated;
grant select (id, transferencia_id, orden, producto_id, cantidad, recibida, salida_id)
  on public.transferencia_lineas_erp to authenticated;

-- public.almacenes_stock_erp: última versión en 20261203000500_stock_operativo.sql; solo cambia la verificación de rol.
create or replace function public.almacenes_stock_erp() returns table(id text)
language sql stable security definer set search_path = '' as $$
  select a.id from privado.almacenes_stock_erp() a
  where privado.puede('inventario.ver')
  order by a.id;
$$;

-- privado.buscar_stock_erp: última versión en 20261207010100_saldo_inicial_stock.sql; solo cambia la verificación de rol.
create or replace function privado.buscar_stock_erp(p_termino text, p_solo_vendible boolean)
returns table(producto_id text, nombre text, unidad text, almacen text, existencia numeric, precio numeric)
language sql stable set search_path = '' as $$
  with productos as (
    select p.legacy_id, p.nombre, p.unidad, round(p.precio_minorista, 2) as precio from public.productos p
    where ((select privado.rol_sistema()) in ('admin', 'vendedor', 'caja') or privado.puede('inventario.ver'))
      and p.activo and p.tipo = 'almacenable' and length(btrim(p.nombre)) > 0
      and (not p_solo_vendible or round(p.precio_minorista, 2) between 0.01 and 999999.99)
      and coalesce(length(p_termino), 0) <= 80
      and (coalesce(btrim(p_termino), '') = ''
        or strpos(lower(p.legacy_id), lower(btrim(p_termino))) > 0
        or strpos(lower(p.nombre), lower(btrim(p_termino))) > 0
        or strpos(lower(p.marca), lower(btrim(p_termino))) > 0)
    order by (p.legacy_id = btrim(p_termino)) desc nulls last, p.nombre, p.legacy_id
    limit case when p_solo_vendible then null else 30 end
  )
  select p.legacy_id, p.nombre, p.unidad, a.id, coalesce(s.cantidad, 0)::numeric, p.precio
  from productos p cross join privado.almacenes_stock_erp() a
  left join public.saldos_stock_erp s on s.producto_id = p.legacy_id and s.almacen = a.id
  where not p_solo_vendible or coalesce(s.cantidad, 0) >= 0.001
  order by (p.legacy_id = btrim(p_termino)) desc nulls last, p.nombre, p.legacy_id, a.id
  limit case when p_solo_vendible then 40 else null end;
$$;

-- public.kardex_stock_erp: última versión en 20261203000500_stock_operativo.sql; solo cambia la verificación de rol.
create or replace function public.kardex_stock_erp(p_termino text, p_almacen text, p_pagina integer)
returns table(id uuid, producto text, unidad text, almacen text, variacion numeric, tipo text, referencia uuid, registrado timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.id, p.nombre, p.unidad, m.almacen, m.variacion, m.tipo, m.referencia, m.registrado
  from public.movimientos_stock_erp m join public.productos p on p.legacy_id = m.producto_id
  where privado.puede('inventario.ver')
    and (coalesce(p_almacen, '') = '' or m.almacen = p_almacen)
    and coalesce(length(p_termino), 0) <= 80
    and (coalesce(btrim(p_termino), '') = ''
      or strpos(lower(p.nombre), lower(btrim(p_termino))) > 0
      or strpos(lower(p.legacy_id), lower(btrim(p_termino))) > 0
      or m.referencia::text = btrim(p_termino))
  order by m.registrado desc, m.id desc limit 26 offset ((greatest(1, least(coalesce(p_pagina, 1), 1000)) - 1) * 25);
$$;

-- public.consultar_existencias_sistema: última versión en 20261207010100_saldo_inicial_stock.sql; solo cambia la verificación de rol.
create or replace function public.consultar_existencias_sistema(termino text, pagina integer)
returns table(nombre text, categoria text, marca text, unidad text, existencia numeric)
language sql stable security definer set search_path = '' as $$
  select p.nombre, p.categoria, p.marca, p.unidad,
    coalesce((select sum(s.cantidad) from public.saldos_stock_erp s where s.producto_id = p.legacy_id), 0)
  from public.productos p
  where privado.puede('inventario.ver')
    and p.tipo = 'almacenable' and length(trim(p.nombre)) > 0
    and coalesce(length(termino), 0) <= 80
    and (coalesce(trim(termino), '') = ''
      or strpos(lower(p.nombre), lower(trim(termino))) > 0
      or strpos(lower(p.marca), lower(trim(termino))) > 0)
  order by p.nombre, p.legacy_id
  limit 26 offset ((greatest(1, least(coalesce(pagina, 1), 1000)) - 1) * 25);
$$;

-- public.stock_critico_erp: última versión en 20261207010600_stock_critico.sql; solo cambia la verificación de rol.
create or replace function public.stock_critico_erp()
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
  where privado.puede('inventario.ver')
    and p.activo and p.tipo = 'almacenable' and p.stock_minimo is not null
    and coalesce(s.disponible, 0) <= p.stock_minimo
  order by (coalesce(s.disponible, 0) - p.stock_minimo), p.nombre, p.legacy_id
  limit 500;
$$;

-- public.listar_almacenes_erp: última versión en 20261207011200_transferencias.sql; solo cambia la verificación de rol.
create or replace function public.listar_almacenes_erp()
returns table(id uuid, codigo text, nombre text, sede_id uuid, sede text, responsable_id uuid,
  responsable text, activo boolean, productos bigint, unidades numeric)
language sql stable security definer set search_path = '' as $$
  select a.id, a.codigo, a.nombre, a.sede_id, s.nombre, a.responsable_id, p.nombre, a.activo,
    (select count(*) from public.saldos_stock_erp x where x.almacen = a.codigo and x.cantidad <> 0),
    coalesce((select sum(x.cantidad) from public.saldos_stock_erp x where x.almacen = a.codigo), 0)
  from public.almacenes a
  left join public.sedes s on s.id = a.sede_id
  left join public.perfiles p on p.id = a.responsable_id
  where privado.puede('inventario.ver') and not a.virtual
  order by a.activo desc, a.nombre, a.codigo;
$$;

-- public.conteo_diferencias_erp: última versión en 20261207011300_conteo_fisico.sql; solo cambia la verificación de rol.
create or replace function public.conteo_diferencias_erp(p_id uuid)
returns table(producto_id text, nombre text, unidad text, teorico numeric, contado numeric,
  diferencia numeric, costo_promedio numeric, valor_diferencia numeric)
language sql stable security definer set search_path = '' as $$
  select l.producto_id, p.nombre, p.unidad, l.teorico, l.contado,
    case when l.contado is null then null else l.contado - l.teorico end,
    case when privado.rol_sistema() = 'admin' then l.costo_promedio end,
    case when privado.rol_sistema() = 'admin' and l.contado is not null
      then round((l.contado - l.teorico) * l.costo_promedio, 2) end
  from public.conteo_lineas_erp l
  join public.productos p on p.legacy_id = l.producto_id
  where l.conteo_id = p_id and privado.puede('inventario.ver')
  order by (l.contado is null) desc, abs(coalesce(l.contado - l.teorico, 0)) desc, p.nombre, l.producto_id;
$$;

-- public.listar_productos_erp: última versión en 20261207010500_inventario_producto.sql; solo cambia la verificación de rol.
create or replace function public.listar_productos_erp(p_tipo text, p_termino text, p_limite int, p_desde int)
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
  perform privado.exigir_permiso('inventario.ver');
  if coalesce(p_tipo, '') not in ('almacenable', 'servicio') or length(v_termino) > 80
     or p_limite not between 1 and 100 or p_desde not between 0 and 1000000 then
    raise exception 'Consulta inválida' using errcode = '22023';
  end if;
  return query
    select p.legacy_id, p.nombre, p.categoria, p.marca, p.descripcion, p.unidad, p.tipo, p.activo,
      case when v_rol = 'admin' then p.costo end,
      -- Almacén trabaja sin precios: solo los roles comerciales ven el precio de venta.
      case when v_rol in ('admin', 'vendedor', 'caja') then p.precio_minorista end, p.sku, p.codigo_barras,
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

-- public.exportar_existencias_erp: última versión en 20261207050400_exportaciones_erp.sql; solo cambia la verificación de rol.
create or replace function public.exportar_existencias_erp(p_termino text)
returns table(codigo text, nombre text, categoria text, marca text, unidad text, existencia numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_permiso('inventario.ver');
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

-- public.exportar_kardex_erp: última versión en 20261207050400_exportaciones_erp.sql; solo cambia la verificación de rol.
create or replace function public.exportar_kardex_erp(p_termino text, p_almacen text)
returns table(producto text, unidad text, almacen text, variacion numeric, tipo text, referencia uuid,
  registrado timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_permiso('inventario.ver');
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
-- Órdenes aprobadas que esperan ingreso, sin importes: lo que necesita quien recibe.
create function public.compras_por_recibir_erp() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_permiso('compra.recibir');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id, 'numero', c.numero, 'proveedor', c.proveedor_nombre, 'creada', c.creada_en,
      'lineas', coalesce((
        select jsonb_agg(jsonb_build_object(
          'producto', l.producto, 'nombre', l.producto_nombre, 'almacen', l.almacen, 'cantidad', l.cantidad
        ) order by l.orden)
        from public.lineas_compra_erp l where l.compra_id = c.id
      ), '[]'::jsonb)
    ) order by c.creada_en, c.numero)
    from (
      select * from public.compras_erp x
      where x.aprobacion = 'aprobada' and x.recibida_en is null and x.anulada is null
      order by x.creada_en, x.numero limit 100
    ) c
  ), '[]'::jsonb);
end $$;

revoke all on function privado.buscar_stock_erp(text, boolean) from public, anon, authenticated, service_role;
revoke all on function public.almacenes_stock_erp(), public.kardex_stock_erp(text, text, integer),
  public.consultar_existencias_sistema(text, integer), public.stock_critico_erp(), public.listar_almacenes_erp(),
  public.conteo_diferencias_erp(uuid), public.listar_productos_erp(text, text, int, int),
  public.exportar_existencias_erp(text), public.exportar_kardex_erp(text, text), public.compras_por_recibir_erp()
  from public, anon, service_role;
grant execute on function public.almacenes_stock_erp(), public.kardex_stock_erp(text, text, integer),
  public.consultar_existencias_sistema(text, integer), public.stock_critico_erp(), public.listar_almacenes_erp(),
  public.conteo_diferencias_erp(uuid), public.listar_productos_erp(text, text, int, int),
  public.exportar_existencias_erp(text), public.exportar_kardex_erp(text, text), public.compras_por_recibir_erp()
  to authenticated;
