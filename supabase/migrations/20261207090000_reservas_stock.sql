-- PT-04.1 · Reserva de repuestos al aprobar una cotización.
--   · La reserva no mueve el kardex: separa unidades del stock físico. Disponible = físico − reservado.
--   · Aprobar una cotización con líneas reserva sus repuestos almacenables (tipo «almacenable» del
--     catálogo). Cada línea reserva en un solo almacén: el que tiene más disponible. Nunca se reserva
--     más de lo disponible; lo que falta queda sin reservar y la cotización lo muestra como faltante
--     (salvo los productos que admiten saldo negativo, que reservan la cantidad completa).
--   · Rechazar o vencer la cotización libera sus reservas. También se liberan al cancelar la orden de
--     trabajo, al retirar el vehículo sin trabajo (la visita pierde su cotización aprobada) y en la
--     salida del vehículo (lo que no se consumió vuelve a estar disponible).
--   · Ninguna salida del kardex (venta, transferencia, merma, ajuste) puede tomar lo reservado: un
--     trigger revisa el saldo que deja cada salida contra lo reservado. Solo el conteo físico (lo que
--     hay realmente) y el saldo inicial quedan fuera de esa regla.
--   · Único punto de descuento del stock:
--       - Cotización de mostrador: la venta que nace de convertir la cotización (código 01). Al
--         insertar cada línea de repuesto, la reserva se marca consumida y el stock sale por
--         privado.mover_stock_erp. La línea de venta guarda el producto y el almacén, así que anular
--         o devolver la venta reingresa el stock como cualquier venta de mostrador, y la cotización
--         que vuelve a «aprobada» reserva de nuevo.
--       - Cotización de taller: el consumo en la orden de trabajo (código 10, PT-04.2). La venta que
--         nace de la cotización de taller no mueve stock (sus líneas no llevan producto).
--   · Nada se borra: la reserva pasa de activa a consumida o liberada, con fecha, usuario y motivo.

create table public.reservas_stock_erp (
  id uuid primary key default gen_random_uuid(),
  producto_id text not null references public.productos(legacy_id),
  almacen text not null,
  cantidad numeric(14,4) not null check (cantidad > 0),
  consumida numeric(14,4) not null default 0 check (consumida >= 0 and consumida <= cantidad),
  origen text not null check (origen in ('cotizacion', 'ot')),
  cotizacion_id uuid references public.cotizaciones_erp(id),
  cotizacion_linea_id uuid references public.cotizacion_lineas_erp(id),
  orden_id uuid references public.ordenes_trabajo(id),
  venta_id uuid references public.ventas_taller(id),
  estado text not null default 'activa' check (estado in ('activa', 'consumida', 'liberada')),
  creada timestamptz not null default now(),
  creada_por uuid references public.perfiles(id),
  cerrada timestamptz,
  cerrada_por uuid references public.perfiles(id),
  motivo_cierre text check (length(motivo_cierre) between 3 and 240),
  constraint reservas_stock_erp_origen check (
    (origen = 'cotizacion' and cotizacion_id is not null and cotizacion_linea_id is not null)
    or (origen = 'ot' and orden_id is not null and cotizacion_id is null and cotizacion_linea_id is null)
  ),
  constraint reservas_stock_erp_cierre check (
    (estado = 'activa') = (cerrada is null)
    and (estado = 'activa' or motivo_cierre is not null)
    and (estado <> 'consumida' or consumida = cantidad)
  )
);
create index reservas_stock_erp_activas_idx on public.reservas_stock_erp (producto_id, almacen)
  where estado = 'activa';
create index reservas_stock_erp_cotizacion_idx on public.reservas_stock_erp (cotizacion_id, cotizacion_linea_id);
create index reservas_stock_erp_orden_idx on public.reservas_stock_erp (orden_id) where orden_id is not null;

alter table public.reservas_stock_erp enable row level security;
revoke all on public.reservas_stock_erp from public, anon, authenticated, service_role;
grant select on public.reservas_stock_erp to authenticated;
create policy reservas_stock_erp_lectura on public.reservas_stock_erp for select to authenticated
  using ((select privado.rol_sistema()) in ('admin', 'vendedor', 'caja', 'mecanico'));
create trigger auditoria_reservas_stock_erp after insert or update or delete on public.reservas_stock_erp
  for each row execute function privado.registrar_auditoria();

-- Unidades reservadas y aún no consumidas de un repuesto en un almacén.
create function privado.reservado_stock_erp(p_producto text, p_almacen text) returns numeric
language sql stable set search_path = '' as $$
  select coalesce(sum(r.cantidad - r.consumida), 0) from public.reservas_stock_erp r
  where r.producto_id = p_producto and r.almacen = p_almacen and r.estado = 'activa';
$$;

-- Almacén operativo con más disponible para un repuesto (empate: código).
create function privado.almacen_disponible_erp(p_producto text, out almacen text, out disponible numeric)
language sql stable set search_path = '' as $$
  select a.id, coalesce(s.cantidad, 0) - privado.reservado_stock_erp(p_producto, a.id)
  from privado.almacenes_stock_erp() a
  left join public.saldos_stock_erp s on s.producto_id = p_producto and s.almacen = a.id
  order by 2 desc, a.id collate "C" limit 1;
$$;

-- Reserva lo que falta de cada línea almacenable de la cotización, hasta lo disponible.
-- Bloquea el producto como el kardex (pg_advisory compartido y fila del producto), así una salida
-- concurrente no toma lo que se está reservando.
create function privado.reservar_cotizacion_erp(p_cotizacion uuid) returns integer
language plpgsql set search_path = '' as $$
declare
  v_cotizacion public.cotizaciones_erp;
  v_orden uuid;
  v_linea public.cotizacion_lineas_erp;
  v_falta numeric;
  v_destino record;
  v_reservas integer := 0;
begin
  select * into strict v_cotizacion from public.cotizaciones_erp where id = p_cotizacion;
  if v_cotizacion.visita_id is not null then
    select o.id into v_orden from public.ordenes_trabajo o where o.visita_id = v_cotizacion.visita_id;
  end if;
  perform pg_advisory_xact_lock_shared(202611300002);
  for v_linea in
    select l.* from public.cotizacion_lineas_erp l
    join public.productos p on p.legacy_id = l.producto_id
    where l.cotizacion_id = p_cotizacion and l.retirada_en is null and l.tipo = 'almacenable'
      and p.tipo = 'almacenable'
    order by l.producto_id collate "C", l.orden
  loop
    perform 1 from public.productos p where p.legacy_id = v_linea.producto_id for no key update;
    v_falta := v_linea.cantidad - coalesce((
      select sum(r.cantidad - r.consumida) from public.reservas_stock_erp r
      where r.cotizacion_linea_id = v_linea.id and r.estado = 'activa'), 0);
    continue when v_falta <= 0;
    select * into v_destino from privado.almacen_disponible_erp(v_linea.producto_id);
    continue when v_destino.almacen is null;
    if not privado.permite_negativo_erp(v_linea.producto_id) then
      v_falta := least(v_falta, greatest(v_destino.disponible, 0));
    end if;
    continue when v_falta <= 0;
    insert into public.reservas_stock_erp (
      producto_id, almacen, cantidad, origen, cotizacion_id, cotizacion_linea_id, orden_id, creada_por
    ) values (
      v_linea.producto_id, v_destino.almacen, v_falta, 'cotizacion', p_cotizacion, v_linea.id, v_orden,
      (select pf.id from public.perfiles pf where pf.id = auth.uid())
    );
    v_reservas := v_reservas + 1;
  end loop;
  return v_reservas;
end $$;

-- Libera las reservas activas de una cotización o de una orden de trabajo, con motivo.
create function privado.liberar_reservas_erp(p_cotizacion uuid, p_orden uuid, p_motivo text) returns integer
language plpgsql set search_path = '' as $$
declare
  v_cantidad integer;
begin
  update public.reservas_stock_erp set estado = 'liberada', cerrada = clock_timestamp(),
    cerrada_por = (select pf.id from public.perfiles pf where pf.id = auth.uid()),
    motivo_cierre = left(p_motivo, 240)
  where estado = 'activa'
    and ((p_cotizacion is not null and cotizacion_id = p_cotizacion)
      or (p_orden is not null and orden_id = p_orden));
  get diagnostics v_cantidad = row_count;
  return v_cantidad;
end $$;

-- Estados de la cotización con líneas: aprobar reserva; rechazar o vencer libera. Una cotización de
-- mostrador convertida ya consumió sus reservas en la venta (lo que quedó se libera); si la venta se
-- anula, la cotización vuelve a aprobada y reserva otra vez. La de taller convertida conserva sus
-- reservas hasta que la orden las consuma.
create function privado.reservas_estado_cotizacion_erp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.presupuesto_global then return null; end if;
  if new.estado = 'aprobada' and (old.estado = 'enviada' or (old.estado = 'convertida' and new.origen = 'mostrador')) then
    perform privado.reservar_cotizacion_erp(new.id);
  elsif new.estado = 'rechazada' then
    perform privado.liberar_reservas_erp(new.id, null, 'Cotización rechazada');
  elsif new.estado = 'vencida' then
    perform privado.liberar_reservas_erp(new.id, null, 'Cotización vencida');
  elsif new.estado = 'convertida' and new.origen = 'mostrador' then
    perform privado.liberar_reservas_erp(new.id, null, 'Cotización convertida en venta sin este repuesto');
  end if;
  return null;
end $$;
create trigger reservas_estado_cotizacion_erp after update of estado on public.cotizaciones_erp
  for each row when (old.estado is distinct from new.estado)
  execute function privado.reservas_estado_cotizacion_erp();

-- La visita pierde su cotización aprobada (cancelar_ot, retirar_sin_trabajo) o el vehículo sale:
-- lo que no se consumió vuelve a estar disponible.
create function privado.reservas_visita_erp() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_orden uuid;
begin
  if old.cotizacion_aprobada_id is not null and new.cotizacion_aprobada_id is distinct from old.cotizacion_aprobada_id then
    perform privado.liberar_reservas_erp(old.cotizacion_aprobada_id, null,
      'La cotización dejó de autorizar el trabajo (orden cancelada o retiro sin trabajo)');
  end if;
  if old.salida is null and new.salida is not null then
    select o.id into v_orden from public.ordenes_trabajo o where o.visita_id = new.id;
    perform privado.liberar_reservas_erp(null, v_orden, 'Salida del vehículo sin consumir el repuesto');
    perform privado.liberar_reservas_erp(q.id, null, 'Salida del vehículo sin consumir el repuesto')
    from public.cotizaciones_erp q where q.visita_id = new.id;
  end if;
  return null;
end $$;
create trigger reservas_visita_erp after update of cotizacion_aprobada_id, salida on public.visitas
  for each row execute function privado.reservas_visita_erp();

-- Cancelar la orden de trabajo libera todas sus reservas.
create function privado.reservas_orden_cancelada_erp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.liberar_reservas_erp(null, new.id,
    'Orden cancelada: ' || coalesce(new.motivo_cancelacion, 'sin motivo'));
  return null;
end $$;
create trigger reservas_orden_cancelada_erp after update of estado on public.ordenes_trabajo
  for each row when (new.estado = 'cancelado' and old.estado is distinct from 'cancelado')
  execute function privado.reservas_orden_cancelada_erp();

-- Ninguna salida toma lo reservado. El kardex ya bloqueó el producto y su saldo; aquí se compara el
-- saldo que deja la salida con lo reservado que sigue activo.
create function privado.validar_reservas_movimiento_erp() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_reservado numeric;
  v_antes numeric;
begin
  v_reservado := privado.reservado_stock_erp(new.producto_id, new.almacen);
  if v_reservado > 0 and new.saldo_cantidad < v_reservado and not privado.permite_negativo_erp(new.producto_id) then
    v_antes := new.saldo_cantidad - new.variacion;
    raise exception 'Stock reservado: de % en % hay %, de los que % están reservados para cotizaciones u órdenes de trabajo. Disponible: %',
      (select p.nombre from public.productos p where p.legacy_id = new.producto_id),
      coalesce((select a.nombre from public.almacenes a where a.codigo = new.almacen), new.almacen),
      trim_scale(v_antes), trim_scale(v_reservado), trim_scale(greatest(v_antes - v_reservado, 0))
      using errcode = '22023';
  end if;
  return null;
end $$;
create trigger validar_reservas_movimiento_erp after insert on public.movimientos_stock_erp
  for each row when (new.variacion < 0 and new.tipo not in ('saldo_inicial', 'conteo'))
  execute function privado.validar_reservas_movimiento_erp();

-- Cotización de mostrador convertida: cada línea de repuesto de la venta toma el producto de su línea
-- de cotización (misma posición, como la arma convertir_cotizacion), consume la reserva y descuenta
-- el stock como venta (01). Es el único descuento de esa venta.
create function privado.vender_reserva_mostrador_erp() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_venta public.ventas_taller;
  v_cotizacion public.cotizaciones_erp;
  v_linea public.cotizacion_lineas_erp;
  v_almacen text;
begin
  if new.producto_id is not null or new.tipo <> 'repuesto' then return new; end if;
  select * into v_venta from public.ventas_taller where id = new.venta_id;
  if v_venta.cotizacion_id is null or v_venta.visita_id is not null then return new; end if;
  select * into v_cotizacion from public.cotizaciones_erp q
  where q.id = v_venta.cotizacion_id and q.origen = 'mostrador' and not q.presupuesto_global;
  if not found then return new; end if;
  select l.* into v_linea from public.cotizacion_lineas_erp l
  where l.cotizacion_id = v_cotizacion.id and l.retirada_en is null
  order by l.orden offset new.orden - 1 limit 1;
  if not found or v_linea.tipo is distinct from 'almacenable' or v_linea.cantidad <> new.cantidad then
    return new;
  end if;

  perform pg_advisory_xact_lock_shared(202611300002);
  perform 1 from public.productos p where p.legacy_id = v_linea.producto_id for no key update;
  select r.almacen into v_almacen from public.reservas_stock_erp r
  where r.cotizacion_linea_id = v_linea.id and r.estado = 'activa'
  order by r.cantidad - r.consumida desc, r.creada limit 1;
  if v_almacen is null then
    select d.almacen into v_almacen from privado.almacen_disponible_erp(v_linea.producto_id) d;
  end if;
  if v_almacen is null then
    raise exception 'No hay un almacén activo para vender %', v_linea.descripcion using errcode = '22023';
  end if;
  update public.reservas_stock_erp set consumida = cantidad, estado = 'consumida', venta_id = new.venta_id,
    cerrada = clock_timestamp(), cerrada_por = (select pf.id from public.perfiles pf where pf.id = auth.uid()),
    motivo_cierre = 'Vendido en NV-' || v_venta.numero
  where cotizacion_linea_id = v_linea.id and estado = 'activa' and almacen = v_almacen;
  perform privado.mover_stock_erp(v_linea.producto_id, v_almacen, -new.cantidad, 'venta', new.venta_id);
  new.producto_id := v_linea.producto_id;
  new.almacen := v_almacen;
  return new;
end $$;
create trigger vender_reserva_mostrador_erp before insert on public.ventas_taller_items
  for each row execute function privado.vender_reserva_mostrador_erp();

-- Liberación manual de una reserva activa, con motivo (por ejemplo, el cliente ya no quiere el repuesto).
create function public.liberar_reserva_erp(p_reserva uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_reserva public.reservas_stock_erp;
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo para liberar la reserva (3 a 240 caracteres)' using errcode = '22023';
  end if;
  select * into v_reserva from public.reservas_stock_erp where id = p_reserva for update;
  if not found then
    raise exception 'Reserva no encontrada' using errcode = '22023';
  end if;
  if v_reserva.estado = 'liberada' then return; end if;
  if v_reserva.estado <> 'activa' then
    raise exception 'La reserva ya se consumió' using errcode = '22023';
  end if;
  update public.reservas_stock_erp set estado = 'liberada', cerrada = clock_timestamp(), cerrada_por = auth.uid(),
    motivo_cierre = v_motivo
  where id = p_reserva;
end $$;

-- Reservas de una cotización por línea: lo pedido, lo reservado, lo consumido y lo que falta.
create function public.reservas_cotizacion_erp(p_cotizacion uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'linea_id', l.id, 'orden', l.orden, 'producto_id', l.producto_id, 'descripcion', l.descripcion,
      'unidad', l.unidad, 'solicitada', l.cantidad,
      'reservada', coalesce(r.activa, 0), 'consumida', coalesce(r.consumida, 0),
      'faltante', greatest(l.cantidad - coalesce(r.activa, 0) - coalesce(r.consumida, 0), 0),
      'reservas', coalesce(r.detalle, '[]'::jsonb)
    ) order by l.orden), '[]'::jsonb)
  from public.cotizacion_lineas_erp l
  left join lateral (
    select sum(x.cantidad - x.consumida) filter (where x.estado = 'activa') as activa,
      sum(x.consumida) as consumida,
      jsonb_agg(jsonb_build_object('id', x.id, 'almacen', x.almacen,
        'almacen_nombre', coalesce(a.nombre, x.almacen), 'cantidad', x.cantidad, 'consumida', x.consumida,
        'estado', x.estado, 'creada', x.creada, 'cerrada', x.cerrada, 'motivo', x.motivo_cierre)
        order by x.creada) as detalle
    from public.reservas_stock_erp x
    left join public.almacenes a on a.codigo = x.almacen
    where x.cotizacion_linea_id = l.id
  ) r on true
  where (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
    and l.cotizacion_id = p_cotizacion and l.retirada_en is null and l.tipo = 'almacenable';
$$;

-- Cotizaciones ya aprobadas al aplicar esta migración: reservan como si se aprobaran hoy. Las de
-- taller solo si la visita sigue abierta y la cotización es su aprobación vigente (también las ya
-- convertidas, porque su venta no descontó stock).
select privado.reservar_cotizacion_erp(q.id)
from public.cotizaciones_erp q
left join public.visitas v on v.id = q.visita_id
where not q.presupuesto_global and q.reemplazada_por is null
  and ((q.origen = 'mostrador' and q.estado = 'aprobada')
    or (q.origen = 'taller' and q.estado in ('aprobada', 'convertida') and v.salida is null
      and v.cotizacion_aprobada_id = q.id))
order by q.creada, q.id;

revoke all on function privado.reservado_stock_erp(text, text), privado.almacen_disponible_erp(text),
  privado.reservar_cotizacion_erp(uuid), privado.liberar_reservas_erp(uuid, uuid, text),
  privado.reservas_estado_cotizacion_erp(), privado.reservas_visita_erp(),
  privado.reservas_orden_cancelada_erp(), privado.validar_reservas_movimiento_erp(),
  privado.vender_reserva_mostrador_erp()
  from public, anon, authenticated, service_role;
revoke all on function public.liberar_reserva_erp(uuid, text), public.reservas_cotizacion_erp(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.liberar_reserva_erp(uuid, text), public.reservas_cotizacion_erp(uuid)
  to authenticated;
