-- Fase D · Corrección de registros guardados.
--   · Clientes: edición directa (nombre, documento, teléfono, estado).
--   · Cotizaciones: edición mientras no tengan venta vigente y retiro del vehículo sin trabajo
--     (la cotización queda rechazada con su motivo).
--   · Ventas de taller: anulación y devolución igual que las de mostrador. Una venta anulada
--     libera la visita, que puede volver a venderse con la cotización corregida.
--   · Órdenes de compra: edición y anulación antes de la recepción.
-- Nada se borra salvo las líneas de una orden aún no recibida, y ese borrado queda auditado.

-- ---------------------------------------------------------------- Clientes
create function public.actualizar_cliente(
  p_id uuid, p_nombre text, p_documento text, p_telefono text, p_activo boolean
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := coalesce(privado.rol_sistema(), '');
  v_cliente public.clientes;
  v_nombre text := btrim(coalesce(p_nombre, ''));
  v_documento text := nullif(btrim(p_documento), '');
  v_telefono text := nullif(btrim(p_telefono), '');
begin
  if v_rol not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_cliente from public.clientes where id = p_id for update;
  if not found then
    raise exception 'Cliente no encontrado' using errcode = '22023';
  end if;
  if p_activo is null or (v_rol <> 'admin' and p_activo is distinct from v_cliente.activo) then
    raise exception 'Solo administración puede activar o desactivar clientes' using errcode = '42501';
  end if;
  if length(v_nombre) not between 2 and 120 or length(v_telefono) > 25 or length(v_documento) > 25
    or (v_documento is not null and privado.normalizar_documento_cliente(v_documento) is null) then
    raise exception 'Revisa el nombre, el DNI/RUC y el teléfono' using errcode = '22023';
  end if;
  if v_documento is not null and exists (
    select 1 from public.clientes c
    where c.id <> p_id and (c.documento = v_documento
      or c.documento_normalizado = privado.normalizar_documento_cliente(v_documento))
  ) then
    raise exception 'Otro cliente ya tiene ese DNI/RUC' using errcode = '22023';
  end if;
  update public.clientes
  set nombre = v_nombre, documento = v_documento, telefono = v_telefono, activo = p_activo
  where id = p_id;
end $$;

-- ---------------------------------------------------------------- Cotizaciones
alter table public.cotizaciones
  add column rechazada timestamptz,
  add column motivo_rechazo text,
  add constraint cotizaciones_rechazo check (
    (rechazada is null and motivo_rechazo is null)
    or (rechazada is not null and length(btrim(motivo_rechazo)) between 3 and 240)
  );

create function public.editar_cotizacion(p_visita uuid, p_descripcion text, p_subtotal numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := coalesce(privado.rol_sistema(), '');
  v_visita public.visitas;
  v_cotizacion public.cotizaciones;
  v_descripcion text := btrim(coalesce(p_descripcion, ''));
begin
  if v_rol not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_descripcion) not between 2 and 1000 or p_subtotal is null or p_subtotal < 0
    or p_subtotal > 8474576271.17 or scale(p_subtotal) > 2 then
    raise exception 'Revisa la descripción y el subtotal' using errcode = '22023';
  end if;
  select * into v_visita from public.visitas where id = p_visita for update;
  if not found then
    raise exception 'Visita no encontrada' using errcode = '22023';
  end if;
  select * into v_cotizacion from public.cotizaciones where visita_id = p_visita for update;
  if not found or v_cotizacion.rechazada is not null then
    raise exception 'La visita no tiene una cotización vigente' using errcode = '22023';
  end if;
  if exists (select 1 from public.ventas_taller where visita_id = p_visita and anulada is null) then
    raise exception 'La cotización ya tiene una venta. Anula la venta para corregirla' using errcode = '22023';
  end if;
  if v_visita.estado not in ('cotizado', 'aprobado') and v_rol <> 'admin' then
    raise exception 'Con el trabajo en curso, solo administración corrige la cotización' using errcode = '42501';
  end if;
  update public.cotizaciones set descripcion = v_descripcion, subtotal = p_subtotal
  where id = v_cotizacion.id;
  -- Una cotización aprobada que cambia vuelve a requerir la aprobación del cliente.
  if v_visita.estado = 'aprobado' then
    update public.visitas set estado = 'cotizado' where id = p_visita;
  end if;
end $$;

create function public.retirar_sin_trabajo(p_visita uuid, p_motivo text, p_kilometraje integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_visita public.visitas;
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo del retiro' using errcode = '22023';
  end if;
  select * into v_visita from public.visitas where id = p_visita for update;
  if not found then
    raise exception 'Visita no encontrada' using errcode = '22023';
  end if;
  if v_visita.estado not in ('ingresado', 'cotizado', 'aprobado') then
    raise exception 'El vehículo ya tiene trabajo en curso' using errcode = '22023';
  end if;
  if p_kilometraje is null or p_kilometraje < v_visita.kilometraje then
    raise exception 'Kilometraje inválido' using errcode = '22023';
  end if;
  if exists (select 1 from public.ventas_taller where visita_id = p_visita and anulada is null) then
    raise exception 'La visita tiene una venta vigente' using errcode = '22023';
  end if;
  update public.cotizaciones set rechazada = now(), motivo_rechazo = v_motivo
  where visita_id = p_visita and rechazada is null;
  insert into public.actas (visita_id, vehiculo_id, cliente_id, tipo, kilometraje, observaciones)
  values (v_visita.id, v_visita.vehiculo_id, v_visita.cliente_id, 'salida', p_kilometraje,
    'Retiro sin trabajo: ' || v_motivo);
  update public.vehiculos set kilometraje = p_kilometraje where id = v_visita.vehiculo_id;
  update public.visitas set estado = 'entregado', salida = now() where id = p_visita;
end $$;

-- ---------------------------------------------------------------- Ventas de taller
-- Una venta de taller ahora puede anularse; la visita y la cotización quedan libres para otra venta.
alter table public.ventas_taller
  drop constraint ventas_taller_origen,
  add constraint ventas_taller_origen check (
    (visita_id is not null and cotizacion_id is not null and placa is not null
      and solicitud_mostrador is null and cliente_mostrador_id is null)
    or (visita_id is null and cotizacion_id is null and placa is null and solicitud_mostrador is not null)
  ),
  drop constraint ventas_taller_visita_id_key,
  drop constraint ventas_taller_cotizacion_id_key;
create unique index ventas_taller_visita_vigente on public.ventas_taller (visita_id)
  where visita_id is not null and anulada is null;
create unique index ventas_taller_cotizacion_vigente on public.ventas_taller (cotizacion_id)
  where cotizacion_id is not null and anulada is null;
create index ventas_taller_visita on public.ventas_taller (visita_id) where visita_id is not null;

create or replace view public.cotizaciones_para_venta with (security_invoker = true) as
select q.visita_id, q.descripcion, q.subtotal, q.igv, q.total, q.creada,
  v.placa, c.nombre as cliente
from public.cotizaciones q
join public.visitas vi on vi.id = q.visita_id
join public.vehiculos v on v.id = vi.vehiculo_id
join public.clientes c on c.id = vi.cliente_id
where vi.estado in ('aprobado','en_proceso','listo','entregado') and q.subtotal > 0
  and q.rechazada is null
  and not exists (select 1 from public.ventas_taller vt where vt.visita_id = vi.id and vt.anulada is null);

create or replace function public.crear_venta_taller(p_visita uuid, p_items jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_visita public.visitas;
  v_cotizacion public.cotizaciones;
  v_venta uuid;
  v_item jsonb;
  v_posicion bigint;
  v_subtotal numeric;
  v_producto text;
  v_almacen text;
  v_salida record;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;

  select * into strict v_visita from public.visitas where id = p_visita for update;
  select id into v_venta from public.ventas_taller where visita_id = p_visita and anulada is null;
  if found then return v_venta; end if;

  if v_visita.estado not in ('aprobado','en_proceso','listo','entregado') then
    raise exception 'La cotización requiere aprobación' using errcode = '22023';
  end if;
  select * into strict v_cotizacion from public.cotizaciones where visita_id = p_visita for share;
  if v_cotizacion.rechazada is not null then
    raise exception 'La cotización fue rechazada' using errcode = '22023';
  end if;
  if v_cotizacion.subtotal <= 0 then
    raise exception 'La cotización requiere un importe positivo' using errcode = '22023';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Detalle de venta inválido' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) not between 1 and 20 then
    raise exception 'Registra entre 1 y 20 líneas' using errcode = '22023';
  end if;

  insert into public.ventas_taller (cotizacion_id, visita_id, cliente, documento, placa, subtotal, igv, registrada_por)
  select v_cotizacion.id, p_visita, c.nombre, c.documento, v.placa, v_cotizacion.subtotal, v_cotizacion.igv, auth.uid()
  from public.vehiculos v join public.clientes c on c.id = v.cliente_id
  where v.id = v_visita.vehiculo_id and c.id = v_visita.cliente_id
  returning id into strict v_venta;

  for v_item, v_posicion in select value, ordinality from jsonb_array_elements(p_items) with ordinality loop
    if coalesce(v_item->>'tipo', '') not in ('servicio','repuesto')
      or coalesce(length(btrim(v_item->>'descripcion')), 0) not between 2 and 1000
      or coalesce(v_item->>'cantidad', '') !~ '^[0-9]{1,5}(\.[0-9]{1,3})?$'
      or coalesce(v_item->>'precio', '') !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$' then
      raise exception 'Detalle de venta inválido' using errcode = '22023';
    end if;
    if (v_item->>'cantidad')::numeric <= 0 then
      raise exception 'Cantidad de venta inválida' using errcode = '22023';
    end if;

    v_producto := nullif(v_item->>'producto_id', '');
    v_almacen := nullif(v_item->>'almacen', '');
    if (v_producto is null) <> (v_almacen is null)
      or coalesce(jsonb_typeof(v_item->'producto_id'), 'null') not in ('string','null')
      or coalesce(jsonb_typeof(v_item->'almacen'), 'null') not in ('string','null')
      or (v_producto is not null and (v_item->>'tipo' <> 'repuesto'
        or length(v_producto) > 150 or length(v_almacen) > 150)) then
      raise exception 'El repuesto requiere producto y almacén válidos' using errcode = '22023';
    end if;
    if v_producto is not null and not exists (
      select 1 from public.productos where legacy_id = v_producto
    ) then
      raise exception 'Repuesto almacenable no disponible' using errcode = '22023';
    end if;

    insert into public.ventas_taller_items (venta_id, orden, tipo, descripcion, cantidad, precio_unitario, producto_id, almacen)
    values (v_venta, v_posicion::int, v_item->>'tipo', btrim(v_item->>'descripcion'),
      (v_item->>'cantidad')::numeric, (v_item->>'precio')::numeric, v_producto, v_almacen);
  end loop;

  select sum(subtotal) into v_subtotal from public.ventas_taller_items where venta_id = v_venta;
  if v_subtotal <> v_cotizacion.subtotal then
    raise exception 'El detalle debe sumar el subtotal aprobado' using errcode = '22023';
  end if;

  for v_salida in
    select producto_id, almacen, sum(cantidad) as cantidad
    from public.ventas_taller_items where venta_id = v_venta and producto_id is not null
    group by producto_id, almacen
    order by producto_id collate "C", almacen collate "C"
  loop
    perform privado.mover_stock_erp(v_salida.producto_id, v_salida.almacen, -v_salida.cantidad, 'venta', v_venta);
  end loop;

  return v_venta;
end $$;

-- Anulación sin cobros: sirve para ventas de mostrador y de taller (conserva el nombre por compatibilidad).
create or replace function public.anular_venta_mostrador(p_venta uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_venta public.ventas_taller;
  v_linea record;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(length(btrim(p_motivo)), 0) not between 3 and 240 then
    raise exception 'Motivo de anulación inválido' using errcode = '22023';
  end if;
  select * into strict v_venta from public.ventas_taller where id = p_venta for update;
  if v_venta.anulada is not null then return; end if;
  if exists(select 1 from public.ventas_taller_cobros where venta_id = p_venta) then
    raise exception 'La venta tiene cobros registrados' using errcode = '22023';
  end if;
  for v_linea in select producto_id, almacen, sum(cantidad) as cantidad
    from public.ventas_taller_items where venta_id = p_venta and producto_id is not null
    group by producto_id, almacen order by producto_id collate "C", almacen collate "C" loop
    perform privado.mover_stock_erp(v_linea.producto_id, v_linea.almacen, v_linea.cantidad, 'devolucion', p_venta);
  end loop;
  update public.ventas_taller set anulada = now(), anulada_por = auth.uid(), motivo_anulacion = btrim(p_motivo)
  where id = p_venta;
end $$;

-- Devolución con reembolso: también para ventas de taller. Solo los repuestos de inventario regresan al almacén.
create or replace function public.devolver_venta_mostrador(p_venta uuid, p_motivo text, p_referencias jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_venta public.ventas_taller;
  v_devolucion public.devoluciones_mostrador;
  v_detalle record;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_fecha timestamptz;
  v_total numeric;
  v_efectivo numeric;
  v_cobros bigint;
  v_turno uuid;
  v_movimiento uuid;
  v_referencias jsonb;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 or jsonb_typeof(p_referencias) is distinct from 'object' then
    raise exception 'Motivo o referencias de devolución inválidos' using errcode = '22023';
  end if;

  select * into strict v_venta from public.ventas_taller where id = p_venta for update;

  select count(*), coalesce(sum(importe), 0), coalesce(sum(importe) filter (where medio = 'efectivo'), 0)
  into v_cobros, v_total, v_efectivo
  from public.ventas_taller_cobros where venta_id = p_venta;
  if v_cobros = 0 then
    raise exception 'La venta no tiene cobros para devolver' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_object_keys(p_referencias)) <> v_cobros or exists (
    select 1 from public.ventas_taller_cobros c where c.venta_id = p_venta and (
      not (p_referencias ? c.id::text)
      or (c.medio = 'efectivo' and (p_referencias -> c.id::text) is distinct from 'null'::jsonb)
      or (c.medio <> 'efectivo' and (
        jsonb_typeof(p_referencias -> c.id::text) is distinct from 'string'
        or length(btrim(p_referencias ->> c.id::text)) not between 1 and 100
      ))
    )
  ) then
    raise exception 'Revisa los cobros y sus referencias de devolución' using errcode = '22023';
  end if;

  select * into v_devolucion from public.devoluciones_mostrador where venta_id = p_venta;
  if found then
    select jsonb_object_agg(d.cobro_id::text, d.referencia) into v_referencias
    from public.devoluciones_mostrador_cobros d where d.devolucion_id = v_devolucion.id;
    if v_devolucion.registrada_por = auth.uid() and v_devolucion.motivo = v_motivo and v_referencias = (
      select jsonb_object_agg(clave, btrim(valor)) from jsonb_each_text(p_referencias) t(clave, valor)
    ) then
      return v_devolucion.id;
    end if;
    raise exception 'La venta ya tiene una devolución registrada' using errcode = '22023';
  end if;
  if v_venta.anulada is not null then
    raise exception 'La venta está anulada' using errcode = '22023';
  end if;

  if v_efectivo > 0 then
    perform privado.bloquear_caja(auth.uid());
    select id into v_turno from public.caja_turnos where operador_id = auth.uid() and cerrada is null;
    if not found then
      raise exception 'Abre un turno de caja para devolver efectivo' using errcode = '22023';
    end if;
    v_movimiento := public.registrar_movimiento_caja(
      gen_random_uuid(), v_turno, 'retiro', v_efectivo, 'Devolución NV-' || v_venta.numero
    );
  end if;

  v_fecha := clock_timestamp();
  insert into public.devoluciones_mostrador (venta_id, motivo, importe, movimiento_caja_id, registrada, registrada_por)
  values (p_venta, v_motivo, v_total, v_movimiento, v_fecha, auth.uid()) returning * into v_devolucion;
  insert into public.devoluciones_mostrador_cobros (devolucion_id, cobro_id, medio, importe, referencia)
  select v_devolucion.id, c.id, c.medio, c.importe, btrim(p_referencias ->> c.id::text)
  from public.ventas_taller_cobros c where c.venta_id = p_venta;

  for v_detalle in select producto_id, almacen, sum(cantidad) as cantidad
    from public.ventas_taller_items where venta_id = p_venta and producto_id is not null
    group by producto_id, almacen order by producto_id collate "C", almacen collate "C" loop
    perform privado.mover_stock_erp(v_detalle.producto_id, v_detalle.almacen, v_detalle.cantidad, 'devolucion', p_venta);
  end loop;
  update public.ventas_taller set anulada = v_fecha, anulada_por = auth.uid(), motivo_anulacion = v_motivo
  where id = p_venta;
  return v_devolucion.id;
end $$;

-- ---------------------------------------------------------------- Órdenes de compra
alter table public.compras_erp
  add column anulada timestamptz,
  add column anulada_por uuid references public.perfiles(id),
  add column motivo_anulacion text,
  add constraint compras_erp_anulacion check (
    (anulada is null and anulada_por is null and motivo_anulacion is null)
    or (anulada is not null and anulada_por is not null and recibida_en is null
      and length(btrim(motivo_anulacion)) between 3 and 240)
  );

create trigger auditoria_lineas_compra_borradas after delete on public.lineas_compra_erp
  for each row execute function privado.registrar_auditoria();

create function public.editar_compra_erp(p_compra uuid, p_lineas jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_compra public.compras_erp;
  v_linea jsonb;
  v_posicion bigint;
  v_nombre text;
  v_total numeric;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if jsonb_typeof(p_lineas) is distinct from 'array' or jsonb_array_length(p_lineas) not between 1 and 20 then
    raise exception 'Registra entre una y veinte líneas' using errcode = '22023';
  end if;
  select * into v_compra from public.compras_erp where id = p_compra for update;
  if not found then
    raise exception 'Orden no encontrada' using errcode = '22023';
  end if;
  if v_compra.recibida_en is not null or v_compra.anulada is not null then
    raise exception 'Solo se corrige una orden pendiente de recepción' using errcode = '22023';
  end if;
  delete from public.lineas_compra_erp where compra_id = p_compra;
  for v_linea, v_posicion in select value, ordinality from jsonb_array_elements(p_lineas) with ordinality loop
    if coalesce(length(v_linea->>'producto'), 0) not between 1 and 250
      or coalesce(length(v_linea->>'almacen'), 0) not between 1 and 250
      or coalesce(v_linea->>'cantidad', '') !~ '^[0-9]{1,5}(\.[0-9]{1,3})?$'
      or coalesce(v_linea->>'costo', '') !~ '^[0-9]{1,8}(\.[0-9]{1,2})?$' then
      raise exception 'Línea de compra inválida' using errcode = '22023';
    end if;
    if (v_linea->>'cantidad')::numeric <= 0 or (v_linea->>'costo')::numeric <= 0 then
      raise exception 'Cantidad y costo deben ser positivos' using errcode = '22023';
    end if;
    select p.nombre into v_nombre from public.productos p
    where p.legacy_id = v_linea->>'producto' and p.activo and p.tipo = 'almacenable';
    if not found or not exists (select 1 from public.almacenes_stock_erp() a where a.id = v_linea->>'almacen') then
      raise exception 'Producto o almacén no disponible' using errcode = '22023';
    end if;
    if exists (select 1 from public.lineas_compra_erp l where l.compra_id = p_compra
      and l.producto = v_linea->>'producto' and l.almacen = v_linea->>'almacen') then
      raise exception 'Cada producto y almacén va en una sola línea' using errcode = '22023';
    end if;
    insert into public.lineas_compra_erp (compra_id, orden, producto, producto_nombre, almacen, cantidad, costo_unitario)
    values (p_compra, v_posicion::int, v_linea->>'producto', v_nombre, v_linea->>'almacen',
      (v_linea->>'cantidad')::numeric, (v_linea->>'costo')::numeric);
  end loop;
  select sum(subtotal) into v_total from public.lineas_compra_erp where compra_id = p_compra;
  update public.compras_erp set total = v_total where id = p_compra;
  return p_compra;
end $$;

create function public.anular_compra_erp(p_compra uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_compra public.compras_erp;
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo de la anulación' using errcode = '22023';
  end if;
  select * into v_compra from public.compras_erp where id = p_compra for update;
  if not found then
    raise exception 'Orden no encontrada' using errcode = '22023';
  end if;
  if v_compra.anulada is not null then return; end if;
  if v_compra.recibida_en is not null then
    raise exception 'La orden ya se recibió: registra la devolución al proveedor' using errcode = '22023';
  end if;
  update public.compras_erp set anulada = now(), anulada_por = auth.uid(), motivo_anulacion = v_motivo
  where id = p_compra;
end $$;

create or replace function public.recibir_compra_erp(p_compra uuid, p_referencia text, p_vence date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_compra public.compras_erp;
  v_linea public.lineas_compra_erp;
  v_referencia text := nullif(upper(btrim(p_referencia)),'');
begin
  if coalesce(privado.rol_sistema(),'') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_referencia) > 100 or (p_vence is not null and not isfinite(p_vence)) then
    raise exception 'Referencia o vencimiento inválido' using errcode = '22023';
  end if;
  select * into v_compra from public.compras_erp where id = p_compra for update;
  if not found then
    raise exception 'Orden no encontrada' using errcode = '22023';
  end if;
  if v_compra.anulada is not null then
    raise exception 'La orden está anulada' using errcode = '22023';
  end if;
  if v_compra.recibida_en is not null then
    if v_compra.referencia_proveedor is distinct from v_referencia or v_compra.vence is distinct from p_vence then
      raise exception 'La orden ya se recibió con otros datos' using errcode = '22023';
    end if;
    return p_compra;
  end if;
  update public.compras_erp set recibida_en = now(), recibida_por = auth.uid(),
    referencia_proveedor = v_referencia, vence = p_vence where id = p_compra;
  for v_linea in select * from public.lineas_compra_erp where compra_id = p_compra order by producto collate "C", almacen collate "C", orden loop
    perform privado.mover_stock_erp(v_linea.producto,v_linea.almacen,v_linea.cantidad,'compra',p_compra);
  end loop;
  return p_compra;
end $$;

-- ---------------------------------------------------------------- Permisos
revoke all on function public.actualizar_cliente(uuid, text, text, text, boolean),
  public.editar_cotizacion(uuid, text, numeric), public.retirar_sin_trabajo(uuid, text, integer),
  public.editar_compra_erp(uuid, jsonb), public.anular_compra_erp(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.actualizar_cliente(uuid, text, text, text, boolean),
  public.editar_cotizacion(uuid, text, numeric), public.retirar_sin_trabajo(uuid, text, integer),
  public.editar_compra_erp(uuid, jsonb), public.anular_compra_erp(uuid, text)
  to authenticated;
