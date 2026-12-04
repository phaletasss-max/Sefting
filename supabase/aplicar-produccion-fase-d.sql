-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (2 archivos)
-- 20261203001900_correccion_registros.sql … 20261203002000_notas_credito.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (exists (select 1 from pg_proc where proname = 'registrar_respuesta_cpe')) then
    raise exception 'Falta una migración anterior (20261203001800_respuesta_cpe). Aplica primero las migraciones previas.';
  end if;
  if to_regclass('public.notas_credito_erp') is not null or exists (select 1 from pg_proc where proname = 'actualizar_cliente') then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261203001900_correccion_registros.sql
-- ---------------------------------------------------------------------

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

-- ---------------------------------------------------------------------
-- 20261203002000_notas_credito.sql
-- ---------------------------------------------------------------------

-- Fase D · Notas de crédito electrónicas.
-- Una venta con boleta o factura aceptada por SUNAT no se puede anular solo en el ERP: primero se
-- emite una nota de crédito total (catálogo 09 de SUNAT). Cuando SUNAT la acepta, la venta puede
-- anularse o devolverse con el flujo normal, que regresa el stock y el dinero.
-- La nota usa la serie del comprobante afectado: F… para facturas, B… para boletas.

alter table public.cpe_ventas_erp add constraint cpe_ventas_erp_id_venta_key unique (id, venta_id);

create table public.notas_credito_erp (
  id uuid primary key default gen_random_uuid(),
  venta_id uuid not null unique references public.ventas_taller(id),
  cpe_id uuid not null unique,
  ambiente text not null check (ambiente in ('pruebas','produccion')),
  tipo_afectado text not null check (tipo_afectado in ('boleta','factura')),
  serie text not null check (serie ~ '^[BF][A-Z0-9]{3}$'),
  numero integer not null check (numero between 1 and 99999999),
  tipo_nota text not null check (tipo_nota in ('01','02','06')),
  motivo text not null check (length(btrim(motivo)) between 3 and 240),
  estado text not null default 'preparado'
    check (estado in ('preparado','enviando','pendiente','incierto','aceptado','rechazado')),
  fecha_emision date not null,
  creado_por uuid not null references public.perfiles(id),
  actualizada timestamptz not null default now(),
  codigo text,
  mensaje text check (length(mensaje) <= 500),
  hash text check (length(hash) <= 200),
  pdf text,
  xml text,
  cdr text,
  proveedor text check (proveedor in ('simulado','pse')),
  foreign key (cpe_id, venta_id) references public.cpe_ventas_erp(id, venta_id),
  foreign key (ambiente, serie) references public.series_cpe_erp(ambiente, serie),
  unique (ambiente, serie, numero),
  check ((tipo_afectado = 'factura' and serie like 'F%') or (tipo_afectado = 'boleta' and serie like 'B%'))
);

alter table public.notas_credito_erp enable row level security;
revoke all on public.notas_credito_erp from public, anon, authenticated, service_role;
grant select on public.notas_credito_erp to authenticated;
create policy leer_notas_credito on public.notas_credito_erp for select to authenticated
  using ((select privado.rol_sistema()) in ('admin','caja'));
create trigger auditoria_notas_credito after insert or update on public.notas_credito_erp
  for each row execute function privado.registrar_auditoria();

create function public.preparar_nota_credito(
  p_venta uuid, p_ambiente text, p_serie text, p_primer_numero integer, p_tipo_nota text, p_motivo text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_venta public.ventas_taller;
  v_cpe public.cpe_ventas_erp;
  v_existente public.notas_credito_erp;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_serie text := upper(btrim(coalesce(p_serie, '')));
  v_numero int;
  v_id uuid;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_tipo_nota, '') not in ('01','02','06') or length(v_motivo) not between 3 and 240
    or v_serie !~ '^[BF][A-Z0-9]{3}$' or p_primer_numero is null or p_primer_numero not between 1 and 99999999 then
    raise exception 'Revisa el tipo de nota, el motivo y la serie' using errcode = '22023';
  end if;
  select * into strict v_venta from public.ventas_taller where id = p_venta for update;
  select * into v_cpe from public.cpe_ventas_erp where venta_id = p_venta;
  if not found or v_cpe.estado <> 'aceptado' then
    raise exception 'La nota de crédito requiere un comprobante aceptado por SUNAT' using errcode = '22023';
  end if;
  if v_cpe.ambiente <> p_ambiente then
    raise exception 'El comprobante se emitió en otro ambiente' using errcode = '22023';
  end if;
  if left(v_serie, 1) <> left(v_cpe.serie, 1) then
    raise exception 'La serie de la nota debe empezar con la misma letra que el comprobante' using errcode = '22023';
  end if;
  if v_venta.anulada is not null then
    raise exception 'La venta ya está anulada' using errcode = '22023';
  end if;
  if exists (select 1 from public.cpe_ventas_erp where ambiente = p_ambiente and serie = v_serie) then
    raise exception 'La nota de crédito necesita una serie propia, distinta de la de boletas y facturas' using errcode = '22023';
  end if;
  select * into v_existente from public.notas_credito_erp where venta_id = p_venta;
  if found then
    if v_existente.serie = v_serie and v_existente.tipo_nota = p_tipo_nota and v_existente.motivo = v_motivo then
      return v_existente.id;
    end if;
    raise exception 'La venta ya tiene una nota de crédito' using errcode = '22023';
  end if;
  insert into public.series_cpe_erp (ambiente, serie, siguiente)
  values (p_ambiente, v_serie, p_primer_numero) on conflict do nothing;
  update public.series_cpe_erp set siguiente = siguiente + 1
  where ambiente = p_ambiente and serie = v_serie and siguiente <= 99999999
  returning siguiente - 1 into strict v_numero;
  insert into public.notas_credito_erp
    (venta_id, cpe_id, ambiente, tipo_afectado, serie, numero, tipo_nota, motivo, fecha_emision, creado_por)
  values
    (p_venta, v_cpe.id, p_ambiente, v_cpe.tipo, v_serie, v_numero, p_tipo_nota, v_motivo,
     (now() at time zone 'America/Lima')::date, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

create function public.iniciar_envio_nota_credito(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  update public.notas_credito_erp set estado = 'enviando', actualizada = now()
  where id = p_id and estado = 'preparado' and fecha_emision = (now() at time zone 'America/Lima')::date;
  return found;
end $$;

-- Solo el servidor, con la clave de servicio, registra lo que responde el proveedor.
create function public.registrar_respuesta_nota_credito(
  p_id uuid, p_estado text, p_codigo text, p_mensaje text, p_hash text,
  p_pdf text, p_xml text, p_cdr text, p_proveedor text
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_nota public.notas_credito_erp;
begin
  if coalesce(p_estado, '') not in ('pendiente', 'incierto', 'aceptado', 'rechazado')
     or (p_estado = 'aceptado' and p_codigo is distinct from '0')
     or coalesce(p_proveedor, '') not in ('simulado', 'pse') then
    raise exception 'Estado fiscal inválido' using errcode = '22023';
  end if;
  select * into v_nota from public.notas_credito_erp where id = p_id for update;
  if not found or v_nota.estado not in ('enviando', 'pendiente', 'incierto') then
    return false;
  end if;
  if p_proveedor = 'simulado' and v_nota.ambiente <> 'pruebas' then
    raise exception 'El modo simulado solo opera en el ambiente de pruebas' using errcode = '22023';
  end if;
  update public.notas_credito_erp set
    estado = p_estado,
    codigo = left(p_codigo, 24),
    mensaje = left(nullif(btrim(p_mensaje), ''), 500),
    hash = case when p_estado = 'aceptado' then left(p_hash, 200) end,
    pdf = case when p_estado = 'aceptado' then left(p_pdf, 2048) end,
    xml = case when p_estado = 'aceptado' then left(p_xml, 2048) end,
    cdr = case when p_estado = 'aceptado' then left(p_cdr, 2048) end,
    proveedor = p_proveedor,
    actualizada = now()
  where id = p_id;
  return true;
end $$;

create function public.notas_credito_por_consultar()
returns table (id uuid, venta_id uuid, serie text, numero integer, estado text, actualizada timestamptz)
language sql stable security definer set search_path = '' as $$
  select n.id, n.venta_id, n.serie, n.numero, n.estado, n.actualizada
  from public.notas_credito_erp n
  where privado.rol_sistema() = 'admin' and n.estado in ('enviando', 'pendiente', 'incierto')
  order by n.actualizada;
$$;

-- Una venta con comprobante solo se anula si SUNAT lo rechazó o si tiene una nota de crédito aceptada.
create or replace function privado.proteger_venta_con_cpe() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.anulada is not null and old.anulada is null
    and exists (select 1 from public.cpe_ventas_erp c where c.venta_id = old.id and c.estado <> 'rechazado')
    and not exists (select 1 from public.notas_credito_erp n where n.venta_id = old.id and n.estado = 'aceptado') then
    raise exception 'La venta tiene un comprobante electrónico: emite una nota de crédito antes de anularla' using errcode = '22023';
  end if;
  return new;
end $$;

-- Una venta con nota de crédito ya no recibe cobros.
create function privado.impedir_cobro_con_nota() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.notas_credito_erp where venta_id = new.venta_id) then
    raise exception 'La venta tiene una nota de crédito' using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function privado.impedir_cobro_con_nota() from public, anon, authenticated, service_role;
create trigger impedir_cobro_con_nota before insert on public.ventas_taller_cobros
  for each row execute function privado.impedir_cobro_con_nota();

revoke all on function public.preparar_nota_credito(uuid, text, text, integer, text, text),
  public.iniciar_envio_nota_credito(uuid),
  public.registrar_respuesta_nota_credito(uuid, text, text, text, text, text, text, text, text),
  public.notas_credito_por_consultar()
  from public, anon, authenticated, service_role;
grant execute on function public.preparar_nota_credito(uuid, text, text, integer, text, text),
  public.iniciar_envio_nota_credito(uuid), public.notas_credito_por_consultar() to authenticated;
grant execute on function public.registrar_respuesta_nota_credito(uuid, text, text, text, text, text, text, text, text)
  to service_role;

-- El diagnóstico informa también el dashboard, la facturación electrónica y la fase D.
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
      and to_regprocedure('public.guardar_producto_erp(text,text,text,text,text,text,text,text,text,numeric,numeric,boolean)') is not null,
    'dashboard', to_regprocedure('public.dashboard_erp(text)') is not null,
    'facturacion_electronica', to_regprocedure('public.documento_venta_erp(uuid)') is not null
      and to_regprocedure('public.cpe_por_consultar()') is not null,
    'correcciones', to_regprocedure('public.actualizar_cliente(uuid,text,text,text,boolean)') is not null
      and to_regprocedure('public.editar_compra_erp(uuid,jsonb)') is not null
      and to_regprocedure('public.retirar_sin_trabajo(uuid,text,integer)') is not null,
    'notas_credito', to_regclass('public.notas_credito_erp') is not null
      and to_regprocedure('public.preparar_nota_credito(uuid,text,text,integer,text,text)') is not null
  );
end $$;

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
      ('20261203001900','correccion_registros'),
      ('20261203002000','notas_credito');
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
