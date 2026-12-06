-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (3 archivos)
-- 20261207090000_reservas_stock.sql … 20261207090200_stock_disponible.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (exists (select 1 from pg_constraint where conname = 'adelantos_erp_medio_check' and pg_get_constraintdef(oid) like '%yape%')) then
    raise exception 'Falta una migración anterior (20261207080500_adelantos_yape_plin). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.reservas_cotizacion_erp(uuid)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207090000_reservas_stock.sql
-- ---------------------------------------------------------------------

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

-- ---------------------------------------------------------------------
-- 20261207090100_consumo_ot.sql
-- ---------------------------------------------------------------------

-- PT-04.2 · Consumo de repuestos en la orden de trabajo.
--   · El repuesto que se usa en una orden sale del almacén como consumo, código 10 de la Tabla 12
--     de SUNAT (salida a producción), al costo promedio vigente del kardex. El kardex lo muestra con
--     el número de la orden (OT-000123). Si la orden tiene una reserva del repuesto, el consumo la
--     consume primero; lo que exceda la reserva debe estar disponible.
--   · Un repuesto consumido que no se usó vuelve al almacén con motivo (código 20, entrada por
--     devolución de producción) al mismo costo con que salió. Nada se borra.
--   · Único punto de descuento en el taller: el consumo de la orden. La venta que nace de la
--     cotización de taller (convertir_cotizacion) no mueve stock. La venta de taller anterior
--     (crear_venta_taller con repuestos del almacén, código 01) y el consumo se excluyen entre sí en
--     la misma visita: si la orden ya consumió repuestos, la venta no puede descontarlos otra vez, y
--     si la venta ya los descontó, la orden no puede consumirlos.
--   · Costo de ventas (PT-07): el costo neto de los consumos de la orden pasa a las líneas de la venta
--     de la visita (costos_venta_erp). Cada consumo de una línea de cotización va a la línea de venta
--     de la misma posición (como la arma convertir_cotizacion); los consumos sin línea (repuestos
--     adicionales) van a la primera línea de la venta. Así el costo y la utilidad bruta por venta y
--     por mes incluyen los repuestos del taller. Si el kardex se recalcula (movimiento con fecha
--     anterior), el costo de la venta se actualiza.
--   · Códigos 10 y 20: confirmar con el contador antes de exportar el registro oficial.

alter table public.movimientos_stock_erp
  drop constraint movimientos_stock_erp_tipo_check,
  add constraint movimientos_stock_erp_tipo_check check (
    tipo in ('compra', 'venta', 'devolucion', 'ajuste', 'saldo_inicial', 'transferencia', 'conteo', 'merma',
      'consumo')
  );

create or replace function privado.tipo_sunat_stock_erp(p_tipo text, p_delta numeric) returns text
language sql immutable set search_path = '' as $$
  select case p_tipo
    when 'saldo_inicial' then '16'
    when 'compra' then '02'
    when 'venta' then '01'
    when 'devolucion' then '05'
    when 'transferencia' then '11'
    when 'merma' then '13'
    when 'conteo' then '28'
    when 'consumo' then case when p_delta < 0 then '10' else '20' end
    else '99'
  end;
$$;

-- Núcleo del kardex (versión de PT-05.1, 20261207011200) que además admite el consumo: la salida exige
-- un repuesto activo y almacenable; la devolución del consumo entra aunque el repuesto ya no esté activo.
create or replace function privado.registrar_movimiento_stock_erp(
  p_producto text, p_almacen text, p_delta numeric, p_tipo text, p_referencia uuid,
  p_costo numeric, p_origen uuid
) returns uuid language plpgsql set search_path = '' as $$
declare
  v_saldo public.saldos_stock_erp;
  v_costo numeric := p_costo;
  v_manual boolean := p_costo is not null;
  v_valor record;
  id_movimiento uuid;
begin
  if p_referencia is null or (auth.uid() is null and p_tipo <> 'saldo_inicial')
    or p_delta is null or p_delta = 0
    or abs(p_delta) > 9999999999.9999 or scale(p_delta) > 4
    or coalesce(p_tipo, '') not in ('compra', 'venta', 'devolucion', 'ajuste', 'saldo_inicial',
      'transferencia', 'conteo', 'merma', 'consumo')
    or (p_tipo in ('venta', 'merma') and p_delta >= 0)
    or (p_tipo in ('compra', 'devolucion') and p_delta <= 0)
    or (p_costo is not null and (p_costo < 0 or p_costo > 99999999.999999)) then
    raise exception 'Movimiento de stock inválido' using errcode = '22023';
  end if;

  -- The legacy importer takes this same advisory lock in exclusive mode.
  perform pg_advisory_xact_lock_shared(202611300002);
  perform legacy_id from public.productos
  where legacy_id = p_producto
    and (p_tipo in ('devolucion', 'saldo_inicial', 'transferencia', 'merma')
      or (p_tipo = 'consumo' and p_delta > 0)
      or (activo and tipo = 'almacenable')) for no key update;
  if not found then
    raise exception 'Repuesto almacenable no disponible' using errcode = '22023';
  end if;
  if not exists (select 1 from privado.almacenes_stock_erp() a where a.id = p_almacen)
    -- El almacén virtual «en tránsito» solo recibe transferencias y sus diferencias.
    and not (p_tipo in ('transferencia', 'merma') and exists (
      select 1 from public.almacenes a where a.codigo = p_almacen and a.virtual and a.activo)) then
    raise exception 'Almacén no disponible' using errcode = '22023';
  end if;

  insert into public.saldos_stock_erp (producto_id, almacen) values (p_producto, p_almacen)
  on conflict (producto_id, almacen) do nothing;
  select * into strict v_saldo from public.saldos_stock_erp
  where producto_id = p_producto and almacen = p_almacen for update;

  if p_delta > 0 and v_costo is null then
    if p_origen is not null then
      select m.costo_unitario into v_costo from public.movimientos_stock_erp m where m.id = p_origen;
    end if;
    if v_costo is null and v_saldo.costo_promedio > 0 then
      v_costo := v_saldo.costo_promedio;
    end if;
    if v_costo is null then
      select coalesce(round(p.costo, 6), 0) into v_costo from public.productos p where p.legacy_id = p_producto;
    end if;
  end if;

  select * into v_valor from privado.valorizar_stock_erp(
    v_saldo.cantidad, v_saldo.valor, v_saldo.costo_promedio, p_delta, v_costo
  );
  if p_delta < 0 and p_tipo <> 'saldo_inicial' and v_valor.saldo_cantidad < 0
    and not privado.permite_negativo_erp(p_producto) then
    raise exception 'Stock insuficiente de % en %: hay %',
      (select p.nombre from public.productos p where p.legacy_id = p_producto),
      coalesce((select a.nombre from public.almacenes a where a.codigo = p_almacen), p_almacen),
      trim_scale(v_saldo.cantidad)
      using errcode = '22023';
  end if;

  insert into public.movimientos_stock_erp (
    producto_id, almacen, variacion, tipo, referencia, registrado_por, tipo_sunat,
    costo_unitario, costo_total, saldo_cantidad, costo_promedio, saldo_valor, costo_manual, origen_id
  ) values (
    p_producto, p_almacen, p_delta, p_tipo, p_referencia,
    (select pf.id from public.perfiles pf where pf.id = auth.uid()),
    privado.tipo_sunat_stock_erp(p_tipo, p_delta),
    v_valor.costo_unitario, v_valor.costo_total, v_valor.saldo_cantidad, v_valor.costo_promedio,
    v_valor.saldo_valor, v_manual and p_origen is null, p_origen
  ) returning id into id_movimiento;

  update public.saldos_stock_erp set cantidad = v_valor.saldo_cantidad, valor = v_valor.saldo_valor,
    costo_promedio = v_valor.costo_promedio, actualizado = now()
  where producto_id = p_producto and almacen = p_almacen;
  return id_movimiento;
end $$;

-- El kardex muestra el consumo con el número de la orden (versión de PT-06.2, 20261207011400).
create or replace function privado.documento_movimiento_erp(p_tipo text, p_referencia uuid)
returns table(tipo_doc text, serie text, numero text, etiqueta text)
language plpgsql stable set search_path = '' as $$
declare
  v_compra public.compras_erp;
  v_venta public.ventas_taller;
  v_cpe public.cpe_ventas_erp;
  v_transferencia public.transferencias_erp;
  v_conteo public.conteos_erp;
  v_orden public.ordenes_trabajo;
begin
  if p_tipo = 'compra' then
    select * into v_compra from public.compras_erp c where c.id = p_referencia;
    if found then
      if v_compra.referencia_proveedor ~ '^[A-Z0-9]{4}-[0-9]{1,8}$' then
        tipo_doc := '01';
        serie := split_part(v_compra.referencia_proveedor, '-', 1);
        numero := split_part(v_compra.referencia_proveedor, '-', 2);
      else
        tipo_doc := '00'; serie := 'OC'; numero := v_compra.numero::text;
      end if;
      etiqueta := concat_ws(' · ', 'OC-' || v_compra.numero, v_compra.referencia_proveedor);
      return next; return;
    end if;
  elsif p_tipo in ('venta', 'devolucion') then
    select * into v_venta from public.ventas_taller v where v.id = p_referencia;
    if found then
      select * into v_cpe from public.cpe_ventas_erp c where c.venta_id = p_referencia;
      if found then
        tipo_doc := case v_cpe.tipo when 'factura' then '01' else '03' end;
        serie := v_cpe.serie; numero := v_cpe.numero::text;
        etiqueta := v_cpe.serie || '-' || v_cpe.numero;
      else
        tipo_doc := '00'; serie := 'NV'; numero := v_venta.numero::text;
        etiqueta := 'NV-' || v_venta.numero;
      end if;
      if p_tipo = 'devolucion' then etiqueta := 'Devolución de ' || etiqueta; end if;
      return next; return;
    end if;
  elsif p_tipo in ('transferencia', 'merma') then
    select * into v_transferencia from public.transferencias_erp t where t.id = p_referencia;
    if found then
      tipo_doc := '00'; serie := 'TR'; numero := v_transferencia.numero::text;
      etiqueta := 'TR-' || v_transferencia.numero || ' · ' || v_transferencia.origen || ' → ' || v_transferencia.destino;
      if p_tipo = 'merma' then etiqueta := 'Diferencia de ' || etiqueta; end if;
      return next; return;
    end if;
  elsif p_tipo = 'conteo' then
    select * into v_conteo from public.conteos_erp c where c.id = p_referencia;
    if found then
      tipo_doc := '00'; serie := 'CI'; numero := v_conteo.numero::text;
      etiqueta := 'Conteo CI-' || v_conteo.numero;
      return next; return;
    end if;
  elsif p_tipo = 'consumo' then
    select * into v_orden from public.ordenes_trabajo o where o.id = p_referencia;
    if found then
      tipo_doc := '00'; serie := 'OT'; numero := v_orden.numero::text;
      etiqueta := 'Consumo ' || v_orden.codigo || coalesce(' · ' || v_orden.placa, '');
      return next; return;
    end if;
  elsif p_tipo = 'saldo_inicial' then
    tipo_doc := '00'; serie := 'SI'; etiqueta := 'Saldo importado';
    return next; return;
  elsif p_tipo = 'ajuste' then
    tipo_doc := '00'; serie := 'AJ'; etiqueta := 'Ajuste manual';
    return next; return;
  end if;
  tipo_doc := '00'; etiqueta := p_tipo;
  return next;
end $$;

create table public.consumos_ot_erp (
  id uuid primary key,
  orden_id uuid not null references public.ordenes_trabajo(id),
  reserva_id uuid references public.reservas_stock_erp(id),
  cotizacion_linea_id uuid references public.cotizacion_lineas_erp(id),
  producto_id text not null references public.productos(legacy_id),
  almacen text not null,
  cantidad numeric(14,4) not null check (cantidad > 0),
  devuelta numeric(14,4) not null default 0 check (devuelta >= 0 and devuelta <= cantidad),
  movimiento_id uuid not null unique references public.movimientos_stock_erp(id),
  nota text check (length(nota) <= 240),
  registrado timestamptz not null default now(),
  registrado_por uuid not null references public.perfiles(id)
);
create index consumos_ot_erp_orden_idx on public.consumos_ot_erp (orden_id, registrado);

create table public.devoluciones_consumo_ot_erp (
  id uuid primary key default gen_random_uuid(),
  consumo_id uuid not null references public.consumos_ot_erp(id),
  cantidad numeric(14,4) not null check (cantidad > 0),
  motivo text not null check (length(motivo) between 3 and 240),
  movimiento_id uuid not null unique references public.movimientos_stock_erp(id),
  registrada timestamptz not null default now(),
  registrada_por uuid not null references public.perfiles(id)
);
create index devoluciones_consumo_ot_erp_consumo_idx on public.devoluciones_consumo_ot_erp (consumo_id);

alter table public.consumos_ot_erp enable row level security;
alter table public.devoluciones_consumo_ot_erp enable row level security;
revoke all on public.consumos_ot_erp, public.devoluciones_consumo_ot_erp from public, anon, authenticated, service_role;
grant select on public.consumos_ot_erp, public.devoluciones_consumo_ot_erp to authenticated;
create policy consumos_ot_erp_lectura on public.consumos_ot_erp for select to authenticated
  using ((select privado.rol_sistema()) in ('admin', 'vendedor', 'caja', 'mecanico'));
create policy devoluciones_consumo_ot_erp_lectura on public.devoluciones_consumo_ot_erp for select to authenticated
  using ((select privado.rol_sistema()) in ('admin', 'vendedor', 'caja', 'mecanico'));
create trigger auditoria_consumos_ot_erp after insert or update or delete on public.consumos_ot_erp
  for each row execute function privado.registrar_auditoria();
create trigger auditoria_devoluciones_consumo_ot_erp after insert or update or delete on public.devoluciones_consumo_ot_erp
  for each row execute function privado.registrar_auditoria();

-- Mecánico de la orden: el responsable o uno de los asignados.
create function privado.mecanico_asignado_ot(p_orden uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from public.ordenes_trabajo o where o.id = p_orden and o.operador_id = auth.uid())
    or exists (select 1 from public.ot_mecanicos m
      where m.orden_id = p_orden and m.mecanico_id = auth.uid() and m.retirado is null);
$$;

create function public.consumir_repuesto_ot(
  p_id uuid, p_orden uuid, p_reserva uuid, p_producto text, p_almacen text, p_cantidad numeric, p_nota text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := coalesce(privado.rol_sistema(), '');
  v_visita public.visitas;
  v_orden public.ordenes_trabajo;
  v_existente public.consumos_ot_erp;
  v_reserva public.reservas_stock_erp;
  v_producto text := nullif(btrim(coalesce(p_producto, '')), '');
  v_almacen text := nullif(btrim(coalesce(p_almacen, '')), '');
  v_nota text := nullif(btrim(coalesce(p_nota, '')), '');
  v_aplica numeric := 0;
  v_movimiento uuid;
begin
  if v_rol not in ('admin', 'vendedor', 'mecanico') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or p_orden is null then
    raise exception 'Abre la orden de trabajo nuevamente antes de registrar el consumo' using errcode = '22023';
  end if;
  if p_cantidad is null or p_cantidad <= 0 or p_cantidad > 99999 or scale(p_cantidad) > 3 then
    raise exception 'Escribe una cantidad mayor que cero, con hasta 3 decimales' using errcode = '22023';
  end if;
  if length(v_nota) > 240 then
    raise exception 'La nota admite hasta 240 caracteres' using errcode = '22023';
  end if;

  v_visita := privado.bloquear_visita_de_ot(p_orden);
  select * into v_orden from public.ordenes_trabajo where id = p_orden for no key update;
  if v_rol = 'mecanico' and not privado.mecanico_asignado_ot(p_orden) then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_existente from public.consumos_ot_erp where id = p_id;
  if found then
    if v_existente.orden_id = p_orden and v_existente.registrado_por = auth.uid() then return p_id; end if;
    raise exception 'La solicitud ya corresponde a otro consumo' using errcode = '22023';
  end if;
  if v_visita.salida is not null or v_orden.estado in ('entregado', 'cancelado') then
    raise exception 'La orden % ya no admite consumos de repuestos', v_orden.codigo using errcode = '22023';
  end if;
  if exists (
    select 1 from public.ventas_taller v join public.ventas_taller_items i on i.venta_id = v.id
    where v.visita_id = v_visita.id and v.anulada is null and i.producto_id is not null
  ) then
    raise exception 'Los repuestos de esta visita ya salieron del almacén con su venta. Anula la venta para registrarlos como consumo de la orden'
      using errcode = '22023';
  end if;

  if p_reserva is not null then
    select * into v_reserva from public.reservas_stock_erp where id = p_reserva;
    if not found or v_reserva.orden_id is distinct from p_orden then
      raise exception 'La reserva no corresponde a la orden %', v_orden.codigo using errcode = '22023';
    end if;
    v_producto := v_reserva.producto_id;
    v_almacen := v_reserva.almacen;
  elsif v_producto is null or v_almacen is null or length(v_producto) > 250 or length(v_almacen) > 150 then
    raise exception 'Elige el repuesto y el almacén del que sale' using errcode = '22023';
  end if;

  -- Mismo orden de bloqueo que el kardex: producto y luego reservas.
  perform pg_advisory_xact_lock_shared(202611300002);
  perform 1 from public.productos p where p.legacy_id = v_producto for no key update;
  if p_reserva is null then
    -- Un repuesto con reserva activa en la orden la consume primero.
    select * into v_reserva from public.reservas_stock_erp r
    where r.orden_id = p_orden and r.producto_id = v_producto and r.almacen = v_almacen and r.estado = 'activa'
    order by r.creada, r.id limit 1 for update;
  else
    select * into v_reserva from public.reservas_stock_erp where id = p_reserva for update;
    if v_reserva.estado <> 'activa' then
      raise exception 'La reserva ya se consumió o se liberó' using errcode = '22023';
    end if;
  end if;
  if v_reserva.id is not null then
    v_aplica := least(p_cantidad, v_reserva.cantidad - v_reserva.consumida);
    update public.reservas_stock_erp set consumida = consumida + v_aplica,
      estado = case when consumida + v_aplica = cantidad then 'consumida' else estado end,
      cerrada = case when consumida + v_aplica = cantidad then clock_timestamp() end,
      cerrada_por = case when consumida + v_aplica = cantidad then auth.uid() end,
      motivo_cierre = case when consumida + v_aplica = cantidad then 'Consumido en ' || v_orden.codigo end
    where id = v_reserva.id;
  end if;

  v_movimiento := privado.registrar_movimiento_stock_erp(v_producto, v_almacen, -p_cantidad, 'consumo', p_orden, null, null);
  insert into public.consumos_ot_erp (
    id, orden_id, reserva_id, cotizacion_linea_id, producto_id, almacen, cantidad, movimiento_id, nota, registrado_por
  ) values (
    p_id, p_orden, v_reserva.id, v_reserva.cotizacion_linea_id, v_producto, v_almacen, p_cantidad, v_movimiento,
    v_nota, auth.uid()
  );
  return p_id;
end $$;

-- Devuelve al almacén lo consumido que no se usó, al costo con que salió.
create function public.devolver_consumo_ot(p_consumo uuid, p_cantidad numeric, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_consumo public.consumos_ot_erp;
  v_orden public.ordenes_trabajo;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_movimiento uuid;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo de la devolución (3 a 240 caracteres)' using errcode = '22023';
  end if;
  if p_cantidad is null or p_cantidad <= 0 or p_cantidad > 99999 or scale(p_cantidad) > 3 then
    raise exception 'Escribe una cantidad mayor que cero, con hasta 3 decimales' using errcode = '22023';
  end if;
  select * into v_consumo from public.consumos_ot_erp where id = p_consumo;
  if not found then
    raise exception 'Consumo no encontrado' using errcode = '22023';
  end if;
  perform privado.bloquear_visita_de_ot(v_consumo.orden_id);
  select * into v_orden from public.ordenes_trabajo where id = v_consumo.orden_id for no key update;
  if v_orden.estado = 'entregado' then
    raise exception 'La orden % ya se entregó: sus repuestos salieron con el vehículo', v_orden.codigo
      using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock_shared(202611300002);
  perform 1 from public.productos p where p.legacy_id = v_consumo.producto_id for no key update;
  select * into v_consumo from public.consumos_ot_erp where id = p_consumo for update;
  if p_cantidad > v_consumo.cantidad - v_consumo.devuelta then
    raise exception 'Solo puedes devolver hasta % de este consumo', trim_scale(v_consumo.cantidad - v_consumo.devuelta)
      using errcode = '22023';
  end if;
  v_movimiento := privado.registrar_movimiento_stock_erp(v_consumo.producto_id, v_consumo.almacen, p_cantidad,
    'consumo', v_consumo.orden_id, null, v_consumo.movimiento_id);
  insert into public.devoluciones_consumo_ot_erp (consumo_id, cantidad, motivo, movimiento_id, registrada_por)
  values (p_consumo, p_cantidad, v_motivo, v_movimiento, auth.uid());
  update public.consumos_ot_erp set devuelta = devuelta + p_cantidad where id = p_consumo;
end $$;

-- La venta de taller con repuestos del almacén (código 01) no descuenta lo que la orden ya consumió.
create function privado.evitar_doble_descuento_taller_erp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.producto_id is not null and exists (
    select 1 from public.ventas_taller v
    join public.ordenes_trabajo o on o.visita_id = v.visita_id
    join public.consumos_ot_erp c on c.orden_id = o.id
    where v.id = new.venta_id and c.cantidad > c.devuelta
  ) then
    raise exception 'Los repuestos de esta visita ya salieron como consumo de la orden de trabajo. Registra la venta sin descontar repuestos del almacén'
      using errcode = '22023';
  end if;
  return new;
end $$;
create trigger evitar_doble_descuento_taller_erp before insert on public.ventas_taller_items
  for each row execute function privado.evitar_doble_descuento_taller_erp();

-- Costo de la venta de una visita con los consumos netos de su orden (ver encabezado).
create function privado.costear_consumos_venta_erp(p_venta uuid) returns void
language plpgsql set search_path = '' as $$
begin
  with venta as (
    select v.id, v.cotizacion_id, v.visita_id from public.ventas_taller v
    where v.id = p_venta and v.visita_id is not null
  ),
  consumo as (
    select c.cotizacion_linea_id, m.costo_total - coalesce((
      select sum(d.costo_total) from public.movimientos_stock_erp d
      where d.origen_id = m.id and d.tipo = 'consumo' and d.variacion > 0), 0) as costo
    from venta v
    join public.ordenes_trabajo o on o.visita_id = v.visita_id
    join public.consumos_ot_erp c on c.orden_id = o.id
    join public.movimientos_stock_erp m on m.id = c.movimiento_id
  ),
  lineas as (
    select l.id, row_number() over (order by l.orden) as posicion
    from venta v join public.cotizacion_lineas_erp l on l.cotizacion_id = v.cotizacion_id
    where l.retirada_en is null
  ),
  items as (
    select i.id, i.orden, i.cantidad from public.ventas_taller_items i
    where i.venta_id = p_venta and i.producto_id is null
  ),
  asignado as (
    select coalesce(it.orden, (select min(x.orden) from items x)) as orden, sum(c.costo) as costo
    from consumo c
    left join lineas l on l.id = c.cotizacion_linea_id
    left join items it on it.orden = l.posicion
    group by 1
  ),
  nuevo as (
    select i.id, coalesce(a.costo, 0) as costo, round(coalesce(a.costo, 0) / i.cantidad, 6) as unitario
    from items i left join asignado a on a.orden = i.orden
  )
  update public.costos_venta_erp k set costo_total = n.costo, costo_unitario = n.unitario, actualizado = now()
  from nuevo n
  where k.id = n.id and (k.costo_total is distinct from n.costo or k.costo_unitario is distinct from n.unitario);
end $$;

create function privado.costear_venta_consumo_item_erp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.ventas_taller v where v.id = new.venta_id and v.visita_id is not null) then
    perform privado.costear_consumos_venta_erp(new.venta_id);
  end if;
  return null;
end $$;
-- Corre después de costear_linea_venta_erp (orden alfabético), que crea la fila de costo.
create trigger costear_venta_consumo_ot_erp after insert on public.ventas_taller_items
  for each row execute function privado.costear_venta_consumo_item_erp();

-- Costea de nuevo las ventas de la visita de una orden.
create function privado.costear_ventas_orden_erp(p_orden uuid) returns void
language plpgsql set search_path = '' as $$
begin
  perform privado.costear_consumos_venta_erp(v.id)
  from public.ventas_taller v join public.ordenes_trabajo o on o.visita_id = v.visita_id
  where o.id = p_orden;
end $$;

create function privado.costear_venta_por_consumo_erp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.costear_ventas_orden_erp(new.orden_id);
  return null;
end $$;
create trigger costear_venta_por_consumo_erp after insert or update on public.consumos_ot_erp
  for each row execute function privado.costear_venta_por_consumo_erp();

-- Un recálculo del kardex (movimiento con fecha anterior) cambia el costo del consumo.
create function privado.costear_venta_por_kardex_consumo_erp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.costear_ventas_orden_erp(new.referencia);
  return null;
end $$;
create trigger costear_venta_por_kardex_consumo_erp after update of costo_total on public.movimientos_stock_erp
  for each row when (new.tipo = 'consumo' and old.costo_total is distinct from new.costo_total)
  execute function privado.costear_venta_por_kardex_consumo_erp();

-- Reservas y consumos de una orden, con nombres y sin costos (los ve también el mecánico).
create function public.repuestos_ot_erp(p_orden uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja', 'mecanico') then
    jsonb_build_object(
      'reservas', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', r.id, 'producto_id', r.producto_id, 'nombre', p.nombre, 'unidad', p.unidad,
          'almacen', r.almacen, 'almacen_nombre', coalesce(a.nombre, r.almacen),
          'cantidad', r.cantidad, 'consumida', r.consumida, 'pendiente',
          case when r.estado = 'activa' then r.cantidad - r.consumida else 0 end,
          'estado', r.estado, 'motivo', r.motivo_cierre) order by r.creada, r.id)
        from public.reservas_stock_erp r
        join public.productos p on p.legacy_id = r.producto_id
        left join public.almacenes a on a.codigo = r.almacen
        where r.orden_id = p_orden), '[]'::jsonb),
      'consumos', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', c.id, 'producto_id', c.producto_id, 'nombre', p.nombre, 'unidad', p.unidad,
          'almacen', c.almacen, 'almacen_nombre', coalesce(a.nombre, c.almacen),
          'cantidad', c.cantidad, 'devuelta', c.devuelta, 'reservado', c.reserva_id is not null,
          'nota', c.nota, 'registrado', c.registrado, 'registrado_por', coalesce(pf.nombre, ''),
          'devoluciones', coalesce((
            select jsonb_agg(jsonb_build_object('cantidad', d.cantidad, 'motivo', d.motivo,
              'registrada', d.registrada) order by d.registrada)
            from public.devoluciones_consumo_ot_erp d where d.consumo_id = c.id), '[]'::jsonb)
          ) order by c.registrado, c.id)
        from public.consumos_ot_erp c
        join public.productos p on p.legacy_id = c.producto_id
        left join public.almacenes a on a.codigo = c.almacen
        left join public.perfiles pf on pf.id = c.registrado_por
        where c.orden_id = p_orden), '[]'::jsonb)
    )
  end;
$$;

revoke all on function privado.mecanico_asignado_ot(uuid), privado.evitar_doble_descuento_taller_erp(),
  privado.costear_consumos_venta_erp(uuid), privado.costear_venta_consumo_item_erp(),
  privado.costear_ventas_orden_erp(uuid), privado.costear_venta_por_consumo_erp(),
  privado.costear_venta_por_kardex_consumo_erp()
  from public, anon, authenticated, service_role;
revoke all on function public.consumir_repuesto_ot(uuid, uuid, uuid, text, text, numeric, text),
  public.devolver_consumo_ot(uuid, numeric, text), public.repuestos_ot_erp(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.consumir_repuesto_ot(uuid, uuid, uuid, text, text, numeric, text),
  public.devolver_consumo_ot(uuid, numeric, text), public.repuestos_ot_erp(uuid)
  to authenticated;

-- ---------------------------------------------------------------------
-- 20261207090200_stock_disponible.sql
-- ---------------------------------------------------------------------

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

-- ---------------------------------------------------------------------
-- Registro en el historial de migraciones de Supabase (si existe)
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then
    return;
  end if;
  create temp table _migraciones_sefting (v text, n text) on commit drop;
  insert into _migraciones_sefting values
      ('20261207090000','reservas_stock'),
      ('20261207090100','consumo_ot'),
      ('20261207090200','stock_disponible');
  if exists (select 1 from information_schema.columns
             where table_schema = 'supabase_migrations'
               and table_name = 'schema_migrations' and column_name = 'name') then
    execute 'insert into supabase_migrations.schema_migrations (version, name)
             select v, n from _migraciones_sefting m
             where not exists (select 1 from supabase_migrations.schema_migrations s where s.version = m.v)';
  else
    execute 'insert into supabase_migrations.schema_migrations (version)
             select v from _migraciones_sefting m
             where not exists (select 1 from supabase_migrations.schema_migrations s where s.version = m.v)';
  end if;
end $$;

commit;
