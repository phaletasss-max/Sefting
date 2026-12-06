-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (4 archivos)
-- 20261207100000_permisos_por_accion.sql … 20261207100300_rol_almacen.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.stock_disponible_erp(text[])') is not null) then
    raise exception 'Falta una migración anterior (20261207090200_stock_disponible). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('privado.puede(text)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207100000_permisos_por_accion.sql
-- ---------------------------------------------------------------------

-- PT-12.1 · Matriz rol × acción.
--
-- Los permisos de las acciones sensibles dejan de estar fijos en cada función: viven en
-- public.permisos_rol (una fila por rol y acción) y se consultan con privado.puede(accion).
-- privado.exigir_permiso(accion) corta con el mismo error de siempre ('Acceso denegado',
-- 42501) y deja en `hint` el código de la acción, para que la app registre el intento (PT-12.3).
--
-- Los valores por defecto reproducen exactamente los permisos que había: nada cambia hasta que
-- un administrador lo decida en Seguridad → Permisos (PT-12.2).
--
-- `conectada` dice si la acción ya se controla con la matriz. Las que están en false
-- (caja, cobros, reservas y conversión de cotizaciones) todavía usan el rol fijo dentro de su
-- función; se conectan cuando se integren esas ramas y recién entonces se pueden editar.
--
-- Funciones que pasan a usar la matriz (solo cambia la verificación de rol; el resto del
-- cuerpo es la última versión de cada una, indicada encima de su definición):
--   stock.ajustar ............ ajustar_stock_erp
--   almacen.gestionar ........ crear_almacen_erp, editar_almacen_erp, cambiar_estado_almacen_erp
--   transferencia.enviar ..... enviar_transferencia_erp
--   transferencia.recibir .... recibir_transferencia_erp
--   transferencia.anular ..... anular_transferencia_erp
--   conteo.registrar ......... abrir_conteo_erp, registrar_conteo_erp, cerrar_conteo_erp
--   conteo.aprobar ........... aprobar_conteo_erp
--   conteo.anular ............ anular_conteo_erp
--   producto.gestionar ....... guardar_producto_erp (las dos firmas), guardar_categoria_producto_erp
--   proveedor.gestionar ...... crear_proveedor_erp
--   compra.registrar ......... crear_compra_erp, editar_compra_erp
--   compra.recibir ........... recibir_compra_erp, recibir_compra_con_fecha_erp
--   compra.anular ............ anular_compra_erp

create table public.roles_sistema (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique check (codigo ~ '^[a-z]{3,20}$'),
  nombre text not null check (length(nombre) between 2 and 40),
  orden smallint not null
);

create table public.acciones_sistema (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique check (codigo ~ '^[a-z]+\.[a-z]+$'),
  modulo text not null check (length(modulo) between 2 and 40),
  descripcion text not null check (length(descripcion) between 3 and 160),
  conectada boolean not null default true,
  orden smallint not null
);

create table public.permisos_rol (
  id uuid primary key default gen_random_uuid(),
  rol text not null references public.roles_sistema(codigo),
  accion text not null references public.acciones_sistema(codigo),
  permitido boolean not null,
  actualizado timestamptz not null default now(),
  actualizado_por uuid references public.perfiles(id),
  unique (rol, accion)
);

insert into public.roles_sistema (codigo, nombre, orden) values
  ('admin', 'Administrador', 1), ('vendedor', 'Vendedor', 2), ('caja', 'Caja', 3), ('mecanico', 'Mecánico', 4);

insert into public.acciones_sistema (codigo, modulo, descripcion, conectada, orden) values
  ('stock.ajustar', 'Inventario', 'Ajustar stock a mano desde el kardex', true, 10),
  ('almacen.gestionar', 'Inventario', 'Crear, editar y desactivar almacenes', true, 11),
  ('transferencia.enviar', 'Inventario', 'Enviar transferencias entre almacenes', true, 12),
  ('transferencia.recibir', 'Inventario', 'Recibir transferencias', true, 13),
  ('transferencia.anular', 'Inventario', 'Anular transferencias en tránsito', true, 14),
  ('conteo.registrar', 'Inventario', 'Abrir, contar y cerrar conteos físicos', true, 15),
  ('conteo.aprobar', 'Inventario', 'Aprobar conteos físicos (ajusta el stock)', true, 16),
  ('conteo.anular', 'Inventario', 'Anular conteos físicos', true, 17),
  ('producto.gestionar', 'Productos', 'Crear y editar productos, servicios y categorías', true, 20),
  ('proveedor.gestionar', 'Compras', 'Registrar proveedores', true, 30),
  ('compra.registrar', 'Compras', 'Crear y corregir órdenes de compra', true, 31),
  ('compra.recibir', 'Compras', 'Recibir órdenes de compra (ingresa el stock)', true, 32),
  ('compra.anular', 'Compras', 'Anular órdenes de compra pendientes', true, 33),
  ('venta.anular', 'Ventas', 'Anular ventas', false, 40),
  ('descuento.autorizar', 'Ventas', 'Autorizar descuentos sobre el tope', false, 41),
  ('cotizacion.aprobar', 'Cotizaciones', 'Registrar la aprobación del cliente', false, 50),
  ('entrega.autorizar', 'Taller', 'Autorizar la entrega de un vehículo con saldo', false, 60),
  ('ot.cancelar', 'Taller', 'Cancelar órdenes de trabajo', false, 61),
  ('caja.reabrir', 'Caja', 'Reabrir un turno de caja cerrado', false, 70),
  ('permisos.gestionar', 'Sistema', 'Cambiar los permisos de cada rol', true, 90);

-- Permisos de hoy, rol por rol.
insert into public.permisos_rol (rol, accion, permitido)
select r.codigo, a.codigo, r.codigo = any (d.roles)
from public.roles_sistema r
cross join public.acciones_sistema a
join (values
  ('stock.ajustar', array['admin']),
  ('almacen.gestionar', array['admin']),
  ('transferencia.enviar', array['admin', 'vendedor', 'caja']),
  ('transferencia.recibir', array['admin', 'vendedor', 'caja']),
  ('transferencia.anular', array['admin']),
  ('conteo.registrar', array['admin', 'vendedor', 'caja']),
  ('conteo.aprobar', array['admin']),
  ('conteo.anular', array['admin']),
  ('producto.gestionar', array['admin']),
  ('proveedor.gestionar', array['admin']),
  ('compra.registrar', array['admin']),
  ('compra.recibir', array['admin']),
  ('compra.anular', array['admin']),
  ('venta.anular', array['admin']),
  ('descuento.autorizar', array['admin']),
  ('cotizacion.aprobar', array['admin', 'vendedor']),
  ('entrega.autorizar', array['admin']),
  ('ot.cancelar', array['admin', 'vendedor']),
  ('caja.reabrir', array['admin']),
  ('permisos.gestionar', array['admin'])
) d(accion, roles) on d.accion = a.codigo;

do $$
declare tabla text;
begin
  foreach tabla in array array['roles_sistema', 'acciones_sistema', 'permisos_rol'] loop
    execute format('alter table public.%I enable row level security', tabla);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', tabla);
    execute format('grant select on public.%I to authenticated', tabla);
    execute format('create trigger auditoria_%s after insert or update or delete on public.%I for each row execute function privado.registrar_auditoria()', tabla, tabla);
  end loop;
end $$;
create policy roles_sistema_lectura on public.roles_sistema for select to authenticated
  using ((select privado.rol_sistema()) is not null);
create policy acciones_sistema_lectura on public.acciones_sistema for select to authenticated
  using ((select privado.rol_sistema()) is not null);
-- Cada usuario ve los permisos de su rol (para mostrar u ocultar botones); el admin, todos.
create policy permisos_rol_lectura on public.permisos_rol for select to authenticated
  using (rol = (select privado.rol_sistema()) or (select privado.rol_sistema()) = 'admin');

-- ¿El usuario actual puede hacer la acción? Sin rol activo (o admin sin 2FA) nunca puede.
create function privado.puede(p_accion text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select pr.permitido from public.permisos_rol pr
    where pr.rol = privado.rol_sistema() and pr.accion = p_accion
  ), false);
$$;
revoke all on function privado.puede(text) from public, anon, service_role;
-- Como privado.rol_sistema: las políticas RLS la evalúan con el rol del usuario.
grant execute on function privado.puede(text) to authenticated;

-- Corta la función que la llama si el usuario no tiene el permiso. El mensaje es el de siempre;
-- el código de la acción va en `hint` para que la app registre el intento (PT-12.3) y en el
-- log del servidor, que sí sobrevive al rollback.
create function privado.exigir_permiso(p_accion text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not privado.puede(p_accion) then
    raise log 'sefting: acceso denegado accion=% usuario=% rol=%',
      p_accion, coalesce(auth.uid()::text, '-'), coalesce(privado.rol_sistema(), '-');
    raise exception 'Acceso denegado' using errcode = '42501', hint = 'permiso:' || p_accion;
  end if;
end $$;
revoke all on function privado.exigir_permiso(text) from public, anon, authenticated, service_role;

-- public.ajustar_stock_erp: última versión en 20261203000500_stock_operativo.sql; solo cambia la verificación de rol.
create or replace function public.ajustar_stock_erp(
  p_id uuid, p_producto text, p_almacen text, p_delta numeric
) returns uuid language plpgsql security definer set search_path = '' as $$
declare existente public.movimientos_stock_erp;
begin
  perform privado.exigir_permiso('stock.ajustar');
  if p_id is null then raise exception 'Movimiento de stock inválido' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ajuste-stock:' || p_id::text, 0));
  select * into existente from public.movimientos_stock_erp where tipo = 'ajuste' and referencia = p_id;
  if found then
    if existente.producto_id = p_producto and existente.almacen = p_almacen
      and existente.variacion = p_delta and existente.registrado_por = auth.uid() then
      return existente.id;
    end if;
    raise exception 'La referencia corresponde a otro ajuste' using errcode = '22023';
  end if;
  return privado.mover_stock_erp(p_producto, p_almacen, p_delta, 'ajuste', p_id);
end $$;

-- public.crear_almacen_erp: última versión en 20261207010700_almacenes.sql; solo cambia la verificación de rol.
create or replace function public.crear_almacen_erp(
  p_id uuid, p_codigo text, p_nombre text, p_sede uuid, p_responsable uuid
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_codigo text := upper(btrim(coalesce(p_codigo, '')));
  v_existente public.almacenes;
begin
  perform privado.exigir_permiso('almacen.gestionar');
  if p_id is null or v_codigo !~ '^[A-Z0-9._-]{1,40}$' then
    raise exception 'El código del almacén admite de 1 a 40 letras, números, punto, guion o guion bajo'
      using errcode = '22023';
  end if;
  perform privado.validar_almacen_erp(p_nombre, p_sede, p_responsable);
  select * into v_existente from public.almacenes where id = p_id;
  if found then
    if v_existente.codigo = v_codigo then return p_id; end if;
    raise exception 'La solicitud ya se usó para otro almacén' using errcode = '22023';
  end if;
  if exists (select 1 from public.almacenes a where lower(a.codigo) = lower(v_codigo)) then
    raise exception 'Ya existe un almacén con el código %', v_codigo using errcode = '22023';
  end if;
  insert into public.almacenes (id, codigo, nombre, sede_id, responsable_id)
  values (p_id, v_codigo, btrim(p_nombre), p_sede, p_responsable);
  return p_id;
end $$;

-- public.editar_almacen_erp: última versión en 20261207010700_almacenes.sql; solo cambia la verificación de rol.
create or replace function public.editar_almacen_erp(
  p_id uuid, p_nombre text, p_sede uuid, p_responsable uuid
) returns uuid language plpgsql security definer set search_path = '' as $$
begin
  perform privado.exigir_permiso('almacen.gestionar');
  perform privado.validar_almacen_erp(p_nombre, p_sede, p_responsable);
  update public.almacenes set nombre = btrim(p_nombre), sede_id = p_sede, responsable_id = p_responsable,
    actualizado = now()
  where id = p_id and (nombre, sede_id, responsable_id) is distinct from (btrim(p_nombre), p_sede, p_responsable);
  if not found and not exists (select 1 from public.almacenes where id = p_id) then
    raise exception 'Almacén no encontrado' using errcode = '22023';
  end if;
  return p_id;
end $$;

-- public.cambiar_estado_almacen_erp: última versión en 20261207011200_transferencias.sql; solo cambia la verificación de rol.
create or replace function public.cambiar_estado_almacen_erp(p_id uuid, p_activo boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_almacen public.almacenes;
begin
  perform privado.exigir_permiso('almacen.gestionar');
  if p_activo is null then
    raise exception 'Indica si el almacén queda activo' using errcode = '22023';
  end if;
  select * into v_almacen from public.almacenes where id = p_id for update;
  if not found then
    raise exception 'Almacén no encontrado' using errcode = '22023';
  end if;
  if v_almacen.virtual then
    raise exception 'El almacén en tránsito no se puede desactivar' using errcode = '22023';
  end if;
  if v_almacen.activo = p_activo then return p_id; end if;
  if not p_activo then
    perform pg_advisory_xact_lock(202611300002);
    if exists (select 1 from public.saldos_stock_erp s where s.almacen = v_almacen.codigo and s.cantidad <> 0) then
      raise exception 'El almacén % tiene stock: transfiérelo o ajústalo antes de desactivarlo', v_almacen.nombre
        using errcode = '22023';
    end if;
    if (select count(*) from public.almacenes a where a.activo and not a.virtual) <= 1 then
      raise exception 'Debe quedar al menos un almacén activo' using errcode = '22023';
    end if;
  end if;
  update public.almacenes set activo = p_activo, actualizado = now() where id = p_id;
  return p_id;
end $$;

-- public.enviar_transferencia_erp: última versión en 20261207011200_transferencias.sql; solo cambia la verificación de rol.
create or replace function public.enviar_transferencia_erp(
  p_id uuid, p_origen text, p_destino text, p_lineas jsonb, p_nota text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_existente public.transferencias_erp;
  v_linea jsonb;
  v_posicion bigint;
  v_cantidad numeric;
  v_salida uuid;
  v_nota text := nullif(btrim(coalesce(p_nota, '')), '');
begin
  perform privado.exigir_permiso('transferencia.enviar');
  if p_id is null or jsonb_typeof(p_lineas) is distinct from 'array'
    or jsonb_array_length(p_lineas) not between 1 and 50 then
    raise exception 'Registra entre una y cincuenta líneas' using errcode = '22023';
  end if;
  if length(v_nota) > 240 then
    raise exception 'La nota admite hasta 240 caracteres' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('transferencia:' || p_id::text, 0));
  select * into v_existente from public.transferencias_erp where id = p_id;
  if found then
    if v_existente.origen = p_origen and v_existente.destino = p_destino
      and v_existente.enviada_por = auth.uid() then
      return p_id;
    end if;
    raise exception 'La solicitud ya se usó para otra transferencia' using errcode = '22023';
  end if;
  if not exists (select 1 from privado.almacenes_stock_erp() a where a.id = p_origen)
    or not exists (select 1 from privado.almacenes_stock_erp() a where a.id = p_destino) then
    raise exception 'Elige almacenes de origen y destino activos' using errcode = '22023';
  end if;
  if p_origen = p_destino then
    raise exception 'El origen y el destino deben ser distintos' using errcode = '22023';
  end if;

  insert into public.transferencias_erp (id, origen, destino, nota, enviada_por)
  values (p_id, p_origen, p_destino, v_nota, auth.uid());

  for v_linea, v_posicion in select value, ordinality from jsonb_array_elements(p_lineas) with ordinality
    order by value->>'producto' collate "C"
  loop
    if coalesce(length(v_linea->>'producto'), 0) not between 1 and 250
      or coalesce(v_linea->>'cantidad', '') !~ '^[0-9]{1,10}(\.[0-9]{1,4})?$'
      or (v_linea->>'cantidad')::numeric <= 0 then
      raise exception 'Revisa el repuesto y la cantidad de cada línea' using errcode = '22023';
    end if;
    if exists (select 1 from public.transferencia_lineas_erp l
      where l.transferencia_id = p_id and l.producto_id = v_linea->>'producto') then
      raise exception 'Cada repuesto va en una sola línea' using errcode = '22023';
    end if;
    v_cantidad := (v_linea->>'cantidad')::numeric;
    v_salida := privado.registrar_movimiento_stock_erp(v_linea->>'producto', p_origen, -v_cantidad,
      'transferencia', p_id, null, null);
    perform privado.registrar_movimiento_stock_erp(v_linea->>'producto', 'TRANSITO', v_cantidad,
      'transferencia', p_id, null, v_salida);
    insert into public.transferencia_lineas_erp (transferencia_id, orden, producto_id, cantidad, costo_unitario, salida_id)
    select p_id, v_posicion::int, v_linea->>'producto', v_cantidad, m.costo_unitario, v_salida
    from public.movimientos_stock_erp m where m.id = v_salida;
  end loop;
  return p_id;
end $$;

-- public.recibir_transferencia_erp: última versión en 20261207011200_transferencias.sql; solo cambia la verificación de rol.
create or replace function public.recibir_transferencia_erp(p_id uuid, p_lineas jsonb, p_nota text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_transferencia public.transferencias_erp;
  v_linea public.transferencia_lineas_erp;
  v_recibida numeric;
  v_texto text;
  v_nota text := nullif(btrim(coalesce(p_nota, '')), '');
  v_diferencias boolean := false;
begin
  perform privado.exigir_permiso('transferencia.recibir');
  if p_lineas is not null and jsonb_typeof(p_lineas) is distinct from 'array' then
    raise exception 'Detalle de recepción inválido' using errcode = '22023';
  end if;
  if length(v_nota) > 240 then
    raise exception 'La nota admite hasta 240 caracteres' using errcode = '22023';
  end if;
  select * into v_transferencia from public.transferencias_erp where id = p_id for update;
  if not found then
    raise exception 'Transferencia no encontrada' using errcode = '22023';
  end if;
  if v_transferencia.estado in ('recibida', 'recibida_con_diferencias') then
    return v_transferencia.estado;
  end if;
  if v_transferencia.estado <> 'enviada' then
    raise exception 'La transferencia está anulada' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(coalesce(p_lineas, '[]'::jsonb)) e
    where not exists (select 1 from public.transferencia_lineas_erp l
      where l.transferencia_id = p_id and l.producto_id = e->>'producto')
  ) then
    raise exception 'La recepción incluye un repuesto que no se envió' using errcode = '22023';
  end if;

  for v_linea in select * from public.transferencia_lineas_erp where transferencia_id = p_id
    order by producto_id collate "C" for update
  loop
    select e->>'recibida' into v_texto from jsonb_array_elements(coalesce(p_lineas, '[]'::jsonb)) e
    where e->>'producto' = v_linea.producto_id limit 1;
    if v_texto is null then
      v_recibida := v_linea.cantidad;
    elsif v_texto !~ '^[0-9]{1,10}(\.[0-9]{1,4})?$' or v_texto::numeric > v_linea.cantidad then
      raise exception 'La cantidad recibida debe estar entre 0 y lo enviado' using errcode = '22023';
    else
      v_recibida := v_texto::numeric;
    end if;
    if v_recibida > 0 then
      perform privado.registrar_movimiento_stock_erp(v_linea.producto_id, 'TRANSITO', -v_recibida,
        'transferencia', p_id, null, null);
      perform privado.registrar_movimiento_stock_erp(v_linea.producto_id, v_transferencia.destino, v_recibida,
        'transferencia', p_id, null, v_linea.salida_id);
    end if;
    if v_recibida < v_linea.cantidad then
      v_diferencias := true;
      perform privado.registrar_movimiento_stock_erp(v_linea.producto_id, 'TRANSITO',
        -(v_linea.cantidad - v_recibida), 'merma', p_id, null, null);
    end if;
    update public.transferencia_lineas_erp set recibida = v_recibida where id = v_linea.id;
  end loop;
  if v_diferencias and v_nota is null then
    raise exception 'Explica la diferencia en la nota de recepción' using errcode = '22023';
  end if;
  update public.transferencias_erp set estado = case when v_diferencias then 'recibida_con_diferencias' else 'recibida' end,
    recibida = now(), recibida_por = auth.uid(), nota_recepcion = v_nota
  where id = p_id;
  return case when v_diferencias then 'recibida_con_diferencias' else 'recibida' end;
end $$;

-- public.anular_transferencia_erp: última versión en 20261207011200_transferencias.sql; solo cambia la verificación de rol.
create or replace function public.anular_transferencia_erp(p_id uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_transferencia public.transferencias_erp;
  v_linea public.transferencia_lineas_erp;
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  perform privado.exigir_permiso('transferencia.anular');
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo de la anulación' using errcode = '22023';
  end if;
  select * into v_transferencia from public.transferencias_erp where id = p_id for update;
  if not found then
    raise exception 'Transferencia no encontrada' using errcode = '22023';
  end if;
  if v_transferencia.estado = 'anulada' then return; end if;
  if v_transferencia.estado <> 'enviada' then
    raise exception 'La transferencia ya se recibió' using errcode = '22023';
  end if;
  for v_linea in select * from public.transferencia_lineas_erp where transferencia_id = p_id
    order by producto_id collate "C"
  loop
    perform privado.registrar_movimiento_stock_erp(v_linea.producto_id, 'TRANSITO', -v_linea.cantidad,
      'transferencia', p_id, null, null);
    perform privado.registrar_movimiento_stock_erp(v_linea.producto_id, v_transferencia.origen, v_linea.cantidad,
      'transferencia', p_id, null, v_linea.salida_id);
  end loop;
  update public.transferencias_erp set estado = 'anulada', anulada = now(), anulada_por = auth.uid(),
    motivo_anulacion = v_motivo
  where id = p_id;
end $$;

-- public.abrir_conteo_erp: última versión en 20261207011300_conteo_fisico.sql; solo cambia la verificación de rol.
create or replace function public.abrir_conteo_erp(p_id uuid, p_almacen text, p_categoria text, p_nota text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_existente public.conteos_erp;
  v_categoria text := nullif(btrim(coalesce(p_categoria, '')), '');
  v_nota text := nullif(btrim(coalesce(p_nota, '')), '');
  v_momento timestamptz := now();
begin
  perform privado.exigir_permiso('conteo.registrar');
  if p_id is null or length(v_categoria) > 80 or length(v_nota) > 240 then
    raise exception 'Revisa la categoría (hasta 80 caracteres) y la nota (hasta 240)' using errcode = '22023';
  end if;
  select * into v_existente from public.conteos_erp where id = p_id;
  if found then
    if v_existente.almacen = p_almacen then return p_id; end if;
    raise exception 'La solicitud ya se usó para otro conteo' using errcode = '22023';
  end if;
  if not exists (select 1 from privado.almacenes_stock_erp() a where a.id = p_almacen) then
    raise exception 'Elige un almacén activo' using errcode = '22023';
  end if;
  if exists (select 1 from public.conteos_erp c where c.almacen = p_almacen and c.estado in ('abierto', 'contado')) then
    raise exception 'Ya hay un conteo en curso en este almacén: termínalo o anúlalo' using errcode = '22023';
  end if;
  if v_categoria is not null and not exists (
    select 1 from public.productos p where p.categoria = v_categoria and p.activo and p.tipo = 'almacenable'
  ) then
    raise exception 'No hay repuestos activos en la categoría %', v_categoria using errcode = '22023';
  end if;

  -- Congela el saldo bajo el mismo candado que los movimientos de stock.
  perform pg_advisory_xact_lock(202611300002);
  insert into public.conteos_erp (id, almacen, categoria, nota, abierto, abierto_por)
  values (p_id, p_almacen, v_categoria, v_nota, v_momento, auth.uid());
  -- Entran los repuestos con saldo en el almacén y, si hay categoría, todos los activos de ella.
  insert into public.conteo_lineas_erp (conteo_id, producto_id, teorico, costo_promedio)
  select p_id, p.legacy_id, coalesce(s.cantidad, 0), coalesce(s.costo_promedio, 0)
  from public.productos p
  left join public.saldos_stock_erp s on s.producto_id = p.legacy_id and s.almacen = p_almacen
  where p.tipo = 'almacenable'
    and (v_categoria is null or p.categoria = v_categoria)
    and ((s.cantidad is not null and s.cantidad <> 0) or (v_categoria is not null and p.activo));
  return p_id;
end $$;

-- public.registrar_conteo_erp: última versión en 20261207011300_conteo_fisico.sql; solo cambia la verificación de rol.
create or replace function public.registrar_conteo_erp(p_conteo uuid, p_codigo text, p_cantidad numeric, p_sumar boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_conteo public.conteos_erp;
  v_producto public.productos;
  v_codigo text := btrim(coalesce(p_codigo, ''));
  v_linea public.conteo_lineas_erp;
  v_saldo record;
begin
  perform privado.exigir_permiso('conteo.registrar');
  if length(v_codigo) not between 1 and 250 or p_cantidad is null or p_cantidad < 0
    or p_cantidad > 9999999999 or scale(p_cantidad) > 4 or p_sumar is null then
    raise exception 'Escribe el código y una cantidad de cero o más (hasta 4 decimales)' using errcode = '22023';
  end if;
  select * into v_conteo from public.conteos_erp where id = p_conteo for update;
  if not found then
    raise exception 'Conteo no encontrado' using errcode = '22023';
  end if;
  if v_conteo.estado <> 'abierto' then
    raise exception 'El conteo ya no está abierto' using errcode = '22023';
  end if;
  select * into v_producto from public.productos p
  where p.tipo = 'almacenable'
    and (p.legacy_id = v_codigo or p.sku = upper(v_codigo) or p.codigo_barras = v_codigo)
  order by (p.legacy_id = v_codigo) desc, (p.codigo_barras = v_codigo) desc
  limit 1;
  if not found then
    raise exception 'No hay un repuesto almacenable con el código %', v_codigo using errcode = '22023';
  end if;
  if v_conteo.categoria is not null and v_producto.categoria is distinct from v_conteo.categoria then
    raise exception '% no pertenece a la categoría %', v_producto.nombre, v_conteo.categoria using errcode = '22023';
  end if;

  select * into v_linea from public.conteo_lineas_erp
  where conteo_id = p_conteo and producto_id = v_producto.legacy_id for update;
  if not found then
    -- Repuesto encontrado sin estar en la lista: su teórico es el saldo del kardex al abrir.
    select * into v_saldo from privado.saldo_kardex_a_erp(v_producto.legacy_id, v_conteo.almacen, v_conteo.abierto);
    insert into public.conteo_lineas_erp (conteo_id, producto_id, teorico, costo_promedio)
    values (p_conteo, v_producto.legacy_id, v_saldo.cantidad, v_saldo.costo_promedio)
    returning * into v_linea;
  end if;
  if p_sumar and coalesce(v_linea.contado, 0) + p_cantidad > 9999999999 then
    raise exception 'Cantidad contada fuera de rango' using errcode = '22023';
  end if;
  update public.conteo_lineas_erp set
    contado = case when p_sumar then coalesce(contado, 0) + p_cantidad else p_cantidad end,
    contado_en = now(), contado_por = auth.uid()
  where id = v_linea.id
  returning * into v_linea;
  return jsonb_build_object('producto_id', v_producto.legacy_id, 'nombre', v_producto.nombre,
    'teorico', v_linea.teorico, 'contado', v_linea.contado);
end $$;

-- public.cerrar_conteo_erp: última versión en 20261207011300_conteo_fisico.sql; solo cambia la verificación de rol.
create or replace function public.cerrar_conteo_erp(p_id uuid, p_pendientes_cero boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_conteo public.conteos_erp;
  v_pendientes integer;
begin
  perform privado.exigir_permiso('conteo.registrar');
  select * into v_conteo from public.conteos_erp where id = p_id for update;
  if not found then
    raise exception 'Conteo no encontrado' using errcode = '22023';
  end if;
  if v_conteo.estado = 'contado' then return; end if;
  if v_conteo.estado <> 'abierto' then
    raise exception 'El conteo ya no está abierto' using errcode = '22023';
  end if;
  select count(*) into v_pendientes from public.conteo_lineas_erp where conteo_id = p_id and contado is null;
  if v_pendientes > 0 and not coalesce(p_pendientes_cero, false) then
    raise exception 'Faltan contar % repuestos: cuéntalos o confirma que no hay ninguno', v_pendientes
      using errcode = '22023';
  end if;
  update public.conteo_lineas_erp set contado = 0, contado_en = now(), contado_por = auth.uid()
  where conteo_id = p_id and contado is null;
  update public.conteos_erp set estado = 'contado', contado = now(), contado_por = auth.uid() where id = p_id;
end $$;

-- public.aprobar_conteo_erp: última versión en 20261207011400_aprobar_conteo.sql; solo cambia la verificación de rol.
create or replace function public.aprobar_conteo_erp(p_id uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_conteo public.conteos_erp;
  v_linea public.conteo_lineas_erp;
  v_ajustes integer := 0;
begin
  perform privado.exigir_permiso('conteo.aprobar');
  select * into v_conteo from public.conteos_erp where id = p_id for update;
  if not found then
    raise exception 'Conteo no encontrado' using errcode = '22023';
  end if;
  if v_conteo.estado = 'aprobado' then
    return (select count(*)::integer from public.movimientos_stock_erp m
      where m.tipo = 'conteo' and m.referencia = p_id);
  end if;
  if v_conteo.estado <> 'contado' then
    raise exception 'Cierra la captura del conteo antes de aprobarlo' using errcode = '22023';
  end if;
  if not exists (select 1 from privado.almacenes_stock_erp() a where a.id = v_conteo.almacen) then
    raise exception 'El almacén del conteo ya no está activo' using errcode = '22023';
  end if;
  for v_linea in select * from public.conteo_lineas_erp
    where conteo_id = p_id and contado is not null and contado <> teorico
    order by producto_id collate "C"
  loop
    perform privado.registrar_movimiento_stock_erp(v_linea.producto_id, v_conteo.almacen,
      v_linea.contado - v_linea.teorico, 'conteo', p_id, null, null);
    v_ajustes := v_ajustes + 1;
  end loop;
  update public.conteos_erp set estado = 'aprobado', aprobado = now(), aprobado_por = auth.uid()
  where id = p_id;
  return v_ajustes;
end $$;

-- public.anular_conteo_erp: última versión en 20261207011300_conteo_fisico.sql; solo cambia la verificación de rol.
create or replace function public.anular_conteo_erp(p_id uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_conteo public.conteos_erp;
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  perform privado.exigir_permiso('conteo.anular');
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo de la anulación' using errcode = '22023';
  end if;
  select * into v_conteo from public.conteos_erp where id = p_id for update;
  if not found then
    raise exception 'Conteo no encontrado' using errcode = '22023';
  end if;
  if v_conteo.estado = 'anulado' then return; end if;
  if v_conteo.estado = 'aprobado' then
    raise exception 'El conteo ya se aprobó: corrige con un nuevo conteo o un ajuste' using errcode = '22023';
  end if;
  update public.conteos_erp set estado = 'anulado', anulado = now(), anulado_por = auth.uid(),
    motivo_anulacion = v_motivo
  where id = p_id;
end $$;

-- public.guardar_producto_erp: última versión en 20261203001500_maestros_productos.sql; solo cambia la verificación de rol.
create or replace function public.guardar_producto_erp(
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
  perform privado.exigir_permiso('producto.gestionar');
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

-- public.guardar_producto_erp: última versión en 20261207010500_inventario_producto.sql; solo cambia la verificación de rol.
create or replace function public.guardar_producto_erp(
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
  perform privado.exigir_permiso('producto.gestionar');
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

-- public.guardar_categoria_producto_erp: última versión en 20261207050200_catalogos_editables.sql; solo cambia la verificación de rol.
create or replace function public.guardar_categoria_producto_erp(p_id uuid, p_nombre text, p_activo boolean)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_nombre text := regexp_replace(btrim(coalesce(p_nombre, '')), '\s+', ' ', 'g');
  v_actual public.categorias_producto;
  v_id uuid;
  v_productos integer := 0;
begin
  perform privado.exigir_permiso('producto.gestionar');
  if length(v_nombre) not between 2 and 60 then
    raise exception 'Escribe el nombre de la categoría (2 a 60 caracteres)' using errcode = '22023';
  end if;
  if p_activo is null then
    raise exception 'Indica si la categoría está activa' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(202612070503);
  if exists (select 1 from public.categorias_producto c
             where lower(c.nombre) = lower(v_nombre) and c.id is distinct from p_id) then
    raise exception 'Ya existe la categoría «%»', v_nombre using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.categorias_producto (nombre, activo, creado_por)
    values (v_nombre, p_activo, auth.uid()) returning id into v_id;
    return jsonb_build_object('id', v_id, 'productos', 0);
  end if;
  select * into v_actual from public.categorias_producto where id = p_id for update;
  if not found then
    raise exception 'La categoría no existe' using errcode = '22023';
  end if;
  update public.categorias_producto set nombre = v_nombre, activo = p_activo,
    actualizado = now(), actualizado_por = auth.uid()
  where id = p_id;
  if v_actual.nombre <> v_nombre then
    update public.productos set categoria = v_nombre, actualizado_en = now()
    where btrim(categoria) = v_actual.nombre;
    get diagnostics v_productos = row_count;
    if v_productos > 0 then
      insert into public.auditoria(actor_id, tabla, registro_id, operacion, antes, despues)
      values (auth.uid(), 'productos', p_id, 'UPDATE',
        jsonb_build_object('categoria', v_actual.nombre),
        jsonb_build_object('categoria', v_nombre, 'productos', v_productos));
    end if;
  end if;
  return jsonb_build_object('id', p_id, 'productos', v_productos);
end $$;

-- public.crear_proveedor_erp: última versión en 20261203000600_compras_erp.sql; solo cambia la verificación de rol.
create or replace function public.crear_proveedor_erp(p_id uuid, p_nombre text, p_ruc text, p_contacto text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_nombre text := btrim(p_nombre);
  v_ruc text := nullif(btrim(p_ruc),'');
  v_contacto text := nullif(btrim(p_contacto),'');
begin
  perform privado.exigir_permiso('proveedor.gestionar');
  if p_id is null or coalesce(length(v_nombre),0) not between 2 and 120
     or (v_ruc is not null and v_ruc !~ '^[0-9]{11}$') or length(v_contacto) > 120 then
    raise exception 'Proveedor inválido' using errcode = '22023';
  end if;
  insert into public.proveedores_erp(id,nombre,ruc,contacto,creado_por)
  values(p_id,v_nombre,v_ruc,v_contacto,auth.uid()) on conflict(id) do nothing;
  if not found and not exists (
    select 1 from public.proveedores_erp p where p.id = p_id and p.creado_por = auth.uid()
      and p.nombre = v_nombre and p.ruc is not distinct from v_ruc and p.contacto is not distinct from v_contacto
  ) then
    raise exception 'La solicitud ya se usó para otro proveedor' using errcode = '22023';
  end if;
  return p_id;
end $$;

-- public.crear_compra_erp: última versión en 20261203000600_compras_erp.sql; solo cambia la verificación de rol.
create or replace function public.crear_compra_erp(p_id uuid, p_proveedor uuid, p_lineas jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_proveedor text;
  v_linea jsonb;
  v_posicion bigint;
  v_producto text;
  v_nombre text;
  v_almacen text;
  v_total numeric;
  v_existente boolean;
begin
  perform privado.exigir_permiso('compra.registrar');
  if p_id is null or p_proveedor is null or jsonb_typeof(p_lineas) is distinct from 'array' then
    raise exception 'Orden inválida' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lineas) not between 1 and 20 then
    raise exception 'Registra entre una y veinte líneas' using errcode = '22023';
  end if;
  select nombre into v_proveedor from public.proveedores_erp where id = p_proveedor;
  if not found then
    raise exception 'Proveedor no encontrado' using errcode = '22023';
  end if;

  insert into public.compras_erp(id,proveedor_id,proveedor_nombre,creada_por)
  values(p_id,p_proveedor,v_proveedor,auth.uid()) on conflict(id) do nothing;
  v_existente := not found;
  if v_existente and not exists (
    select 1 from public.compras_erp c where c.id = p_id and c.proveedor_id = p_proveedor and c.creada_por = auth.uid()
      and (select count(*) from public.lineas_compra_erp l where l.compra_id = p_id) = jsonb_array_length(p_lineas)
  ) then
    raise exception 'La solicitud ya se usó para otra orden' using errcode = '22023';
  end if;

  for v_linea,v_posicion in select value,ordinality from jsonb_array_elements(p_lineas) with ordinality loop
    v_producto := v_linea->>'producto';
    v_almacen := v_linea->>'almacen';
    if coalesce(length(v_producto),0) = 0 or coalesce(length(v_almacen),0) = 0
      or coalesce(v_linea->>'cantidad','') !~ '^[0-9]{1,5}(\.[0-9]{1,3})?$'
      or coalesce(v_linea->>'costo','') !~ '^[0-9]{1,8}(\.[0-9]{1,2})?$' then
      raise exception 'Línea de compra inválida' using errcode = '22023';
    end if;
    if (v_linea->>'cantidad')::numeric <= 0 or (v_linea->>'costo')::numeric <= 0 then
      raise exception 'Cantidad y costo deben ser positivos' using errcode = '22023';
    end if;
    if v_existente then
      if not exists (
        select 1 from public.lineas_compra_erp l where l.compra_id = p_id and l.orden = v_posicion
          and l.producto = v_producto and l.almacen = v_almacen
          and l.cantidad = (v_linea->>'cantidad')::numeric and l.costo_unitario = (v_linea->>'costo')::numeric
      ) then
        raise exception 'La solicitud ya se usó para otra orden' using errcode = '22023';
      end if;
    else
      select p.nombre into v_nombre from public.productos p where p.legacy_id = v_producto and p.activo and p.tipo = 'almacenable';
      if not found or not exists (select 1 from public.almacenes_stock_erp() a where a.id = v_almacen) then
        raise exception 'Producto o almacén no disponible' using errcode = '22023';
      end if;
      insert into public.lineas_compra_erp(compra_id,orden,producto,producto_nombre,almacen,cantidad,costo_unitario)
      values(p_id,v_posicion::int,v_producto,v_nombre,v_almacen,(v_linea->>'cantidad')::numeric,(v_linea->>'costo')::numeric);
    end if;
  end loop;

  if not v_existente then
    select sum(subtotal) into v_total from public.lineas_compra_erp where compra_id = p_id;
    if v_total <= 0 then
      raise exception 'El importe de la orden debe ser positivo' using errcode = '22023';
    end if;
    update public.compras_erp set total = v_total where id = p_id;
  end if;
  return p_id;
end $$;

-- public.editar_compra_erp: última versión en 20261203001900_correccion_registros.sql; solo cambia la verificación de rol.
create or replace function public.editar_compra_erp(p_compra uuid, p_lineas jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_compra public.compras_erp;
  v_linea jsonb;
  v_posicion bigint;
  v_nombre text;
  v_total numeric;
begin
  perform privado.exigir_permiso('compra.registrar');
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

-- public.recibir_compra_erp: última versión en 20261203001900_correccion_registros.sql; solo cambia la verificación de rol.
create or replace function public.recibir_compra_erp(p_compra uuid, p_referencia text, p_vence date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_compra public.compras_erp;
  v_linea public.lineas_compra_erp;
  v_referencia text := nullif(upper(btrim(p_referencia)),'');
begin
  perform privado.exigir_permiso('compra.recibir');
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

-- public.recibir_compra_con_fecha_erp: última versión en 20261207010400_kardex_fecha_anterior.sql; solo cambia la verificación de rol.
create or replace function public.recibir_compra_con_fecha_erp(
  p_compra uuid, p_referencia text, p_vence date, p_fecha date, p_motivo text
) returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_compra public.compras_erp;
  v_hoy date := (now() at time zone 'America/Lima')::date;
  v_fecha timestamptz;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_cambios integer;
begin
  perform privado.exigir_permiso('compra.recibir');
  if p_fecha is null or not isfinite(p_fecha) or p_fecha >= v_hoy then
    raise exception 'La fecha de recepción debe ser anterior a hoy' using errcode = '22023';
  end if;
  if p_fecha < v_hoy - 366 then
    raise exception 'La fecha de recepción no puede tener más de un año' using errcode = '22023';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe por qué se registra con fecha anterior' using errcode = '22023';
  end if;
  v_fecha := (p_fecha + time '12:00') at time zone 'America/Lima';

  select * into v_compra from public.compras_erp where id = p_compra for update;
  if not found then
    raise exception 'Orden no encontrada' using errcode = '22023';
  end if;
  if v_compra.recibida_en is not null and v_compra.recibida_en <> v_fecha then
    raise exception 'La orden ya se recibió' using errcode = '22023';
  end if;
  perform public.recibir_compra_erp(p_compra, p_referencia, p_vence);
  update public.compras_erp set recibida_en = v_fecha where id = p_compra and recibida_en <> v_fecha;
  v_cambios := privado.fechar_movimientos_erp('compra', p_compra, v_fecha, v_motivo);
  return v_cambios;
end $$;

-- public.anular_compra_erp: última versión en 20261203001900_correccion_registros.sql; solo cambia la verificación de rol.
create or replace function public.anular_compra_erp(p_compra uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_compra public.compras_erp;
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  perform privado.exigir_permiso('compra.anular');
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
revoke all on function public.ajustar_stock_erp(uuid, text, text, numeric),
  public.crear_almacen_erp(uuid, text, text, uuid, uuid), public.editar_almacen_erp(uuid, text, uuid, uuid),
  public.cambiar_estado_almacen_erp(uuid, boolean),
  public.enviar_transferencia_erp(uuid, text, text, jsonb, text), public.recibir_transferencia_erp(uuid, jsonb, text),
  public.anular_transferencia_erp(uuid, text),
  public.abrir_conteo_erp(uuid, text, text, text), public.registrar_conteo_erp(uuid, text, numeric, boolean),
  public.cerrar_conteo_erp(uuid, boolean), public.aprobar_conteo_erp(uuid), public.anular_conteo_erp(uuid, text),
  public.guardar_producto_erp(text, text, text, text, text, text, text, text, text, numeric, numeric, boolean),
  public.guardar_producto_erp(text, text, text, text, text, text, text, text, text, numeric, numeric, boolean,
    text, numeric, numeric, text, boolean),
  public.guardar_categoria_producto_erp(uuid, text, boolean),
  public.crear_proveedor_erp(uuid, text, text, text), public.crear_compra_erp(uuid, uuid, jsonb),
  public.editar_compra_erp(uuid, jsonb), public.recibir_compra_erp(uuid, text, date),
  public.recibir_compra_con_fecha_erp(uuid, text, date, date, text), public.anular_compra_erp(uuid, text)
  from public, anon, service_role;
grant execute on function public.ajustar_stock_erp(uuid, text, text, numeric),
  public.crear_almacen_erp(uuid, text, text, uuid, uuid), public.editar_almacen_erp(uuid, text, uuid, uuid),
  public.cambiar_estado_almacen_erp(uuid, boolean),
  public.enviar_transferencia_erp(uuid, text, text, jsonb, text), public.recibir_transferencia_erp(uuid, jsonb, text),
  public.anular_transferencia_erp(uuid, text),
  public.abrir_conteo_erp(uuid, text, text, text), public.registrar_conteo_erp(uuid, text, numeric, boolean),
  public.cerrar_conteo_erp(uuid, boolean), public.aprobar_conteo_erp(uuid), public.anular_conteo_erp(uuid, text),
  public.guardar_producto_erp(text, text, text, text, text, text, text, text, text, numeric, numeric, boolean),
  public.guardar_producto_erp(text, text, text, text, text, text, text, text, text, numeric, numeric, boolean,
    text, numeric, numeric, text, boolean),
  public.guardar_categoria_producto_erp(uuid, text, boolean),
  public.crear_proveedor_erp(uuid, text, text, text), public.crear_compra_erp(uuid, uuid, jsonb),
  public.editar_compra_erp(uuid, jsonb), public.recibir_compra_erp(uuid, text, date),
  public.recibir_compra_con_fecha_erp(uuid, text, date, date, text), public.anular_compra_erp(uuid, text)
  to authenticated;

-- ---------------------------------------------------------------------
-- 20261207100100_intentos_denegados.sql
-- ---------------------------------------------------------------------

-- PT-12.3 · Intentos denegados en auditoría.
--
-- Cuando una función conectada a la matriz (PT-12.1) niega una acción, el error 42501
-- deshace toda la transacción: un insert en public.auditoria hecho ahí mismo también se
-- perdería. Postgres no tiene transacciones autónomas; la única forma de escribir desde la
-- transacción que falla es abrir otra conexión (dblink o pg_background), y eso exige guardar
-- en la base una cadena de conexión con credenciales: se descartó por seguridad (y PGlite,
-- donde corren las pruebas, no tiene esas extensiones).
--
-- Se registra en dos lugares:
--   1. privado.exigir_permiso escribe `raise log` (log de Postgres en Supabase), que no se
--      deshace con el rollback. Sirve de rastro aunque el cliente no colabore.
--   2. La app, al recibir 42501 con hint `permiso:<acción>`, llama en una transacción nueva a
--      public.registrar_acceso_denegado(acción), que deja la fila en auditoria
--      (tabla 'acciones_sistema', operación 'DENEGADO'). El usuario sigue viendo el mismo
--      «Acceso denegado».
-- La función solo registra lo que es verdad: el usuario autenticado no tiene ese permiso. Si lo
-- tiene, no escribe nada. Un mismo intento repetido queda una vez por minuto.

create index auditoria_denegados_idx on public.auditoria (actor_id, registro_id, fecha desc)
  where operacion = 'DENEGADO';

create function public.registrar_acceso_denegado(p_accion text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_accion public.acciones_sistema;
  v_rol text;
begin
  if auth.uid() is null then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select p.rol into v_rol from public.perfiles p where p.id = auth.uid();
  if not found then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_accion from public.acciones_sistema where codigo = p_accion;
  if not found then
    raise exception 'La acción indicada no existe' using errcode = '22023';
  end if;
  if not v_accion.conectada or privado.puede(p_accion) then
    return false;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('acceso-denegado:' || auth.uid()::text || ':' || p_accion, 0));
  if exists (
    select 1 from public.auditoria a
    where a.operacion = 'DENEGADO' and a.actor_id = auth.uid() and a.registro_id = v_accion.id
      and a.fecha > now() - interval '1 minute'
  ) then
    return false;
  end if;
  insert into public.auditoria (actor_id, tabla, registro_id, operacion, antes, despues)
  values (auth.uid(), 'acciones_sistema', v_accion.id, 'DENEGADO', null,
    jsonb_build_object('accion', v_accion.codigo, 'descripcion', v_accion.descripcion,
      'rol', v_rol, 'rol_activo', privado.rol_sistema()));
  return true;
end $$;

revoke all on function public.registrar_acceso_denegado(text) from public, anon, service_role;
grant execute on function public.registrar_acceso_denegado(text) to authenticated;

-- ---------------------------------------------------------------------
-- 20261207100200_pantalla_permisos.sql
-- ---------------------------------------------------------------------

-- PT-12.2 · Pantalla de permisos (Seguridad → Permisos).
--
-- Solo un administrador con 2FA (privado.rol_sistema() = 'admin') cambia la matriz, acción por
-- acción, con motivo. Cada cambio deja:
--   * una fila en public.permisos_historial (rol, acción, antes, después, motivo, quién, cuándo);
--   * la fila de public.permisos_rol actualizada, con su rastro en public.auditoria.
-- Nada se borra: un permiso se quita poniendo permitido = false.
--
-- Reglas que no se pueden romper desde la pantalla:
--   * permisos.gestionar es solo del administrador: nadie se lo quita (el admin no puede dejarse
--     sin acceso a esta pantalla) ni se lo da a otro rol.
--   * Las acciones con `conectada = false` todavía usan el rol fijo en su función: cambiarlas
--     aquí no tendría efecto, así que se rechazan hasta que se conecten.

create table public.permisos_historial (
  id uuid primary key default gen_random_uuid(),
  rol text not null references public.roles_sistema(codigo),
  accion text not null references public.acciones_sistema(codigo),
  antes boolean not null,
  despues boolean not null,
  motivo text not null check (length(motivo) between 3 and 240),
  cambiado_por uuid not null references public.perfiles(id),
  cambiado_en timestamptz not null default now()
);
create index permisos_historial_fecha_idx on public.permisos_historial (cambiado_en desc);

alter table public.permisos_historial enable row level security;
revoke all on public.permisos_historial from public, anon, authenticated, service_role;
grant select on public.permisos_historial to authenticated;
create policy permisos_historial_lectura on public.permisos_historial for select to authenticated
  using ((select privado.rol_sistema()) = 'admin');
create trigger auditoria_permisos_historial after insert or update or delete on public.permisos_historial
  for each row execute function privado.registrar_auditoria();

-- Matriz completa e historial reciente, para la pantalla.
create function public.permisos_erp() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if privado.rol_sistema() is distinct from 'admin' or not privado.puede('permisos.gestionar') then
    raise exception 'Acceso denegado' using errcode = '42501', hint = 'permiso:permisos.gestionar';
  end if;
  return jsonb_build_object(
    'roles', coalesce((
      select jsonb_agg(jsonb_build_object('codigo', r.codigo, 'nombre', r.nombre) order by r.orden, r.codigo)
      from public.roles_sistema r
    ), '[]'::jsonb),
    'acciones', coalesce((
      select jsonb_agg(jsonb_build_object(
        'codigo', a.codigo, 'modulo', a.modulo, 'descripcion', a.descripcion, 'conectada', a.conectada,
        'roles', coalesce((
          select jsonb_agg(p.rol order by p.rol) from public.permisos_rol p
          where p.accion = a.codigo and p.permitido
        ), '[]'::jsonb)
      ) order by a.orden, a.codigo)
      from public.acciones_sistema a
    ), '[]'::jsonb),
    'historial', coalesce((
      select jsonb_agg(jsonb_build_object(
        'fecha', h.cambiado_en, 'rol', h.rol, 'accion', h.accion, 'antes', h.antes, 'despues', h.despues,
        'motivo', h.motivo, 'usuario', coalesce(u.nombre, 'Usuario')
      ) order by h.cambiado_en desc, h.id)
      from (
        select * from public.permisos_historial
        order by cambiado_en desc, id limit 30
      ) h
      left join public.perfiles u on u.id = h.cambiado_por
    ), '[]'::jsonb)
  );
end $$;

-- Fija qué roles tienen una acción. Devuelve cuántos roles cambiaron.
create function public.guardar_permisos_accion(p_accion text, p_roles text[], p_motivo text)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_accion public.acciones_sistema;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_fila public.permisos_rol;
  v_nuevo boolean;
  v_cambios integer := 0;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501', hint = 'permiso:permisos.gestionar';
  end if;
  perform privado.exigir_permiso('permisos.gestionar');
  select * into v_accion from public.acciones_sistema where codigo = p_accion;
  if not found then
    raise exception 'La acción indicada no existe' using errcode = '22023';
  end if;
  if not v_accion.conectada then
    raise exception 'Esta acción todavía usa un rol fijo; se podrá cambiar cuando se conecte a la matriz'
      using errcode = '22023';
  end if;
  if p_roles is null or cardinality(p_roles) > 20 or exists (
    select 1 from unnest(p_roles) r(codigo)
    where r.codigo is null or not exists (select 1 from public.roles_sistema s where s.codigo = r.codigo)
  ) then
    raise exception 'Alguno de los roles no existe' using errcode = '22023';
  end if;
  if p_accion = 'permisos.gestionar'
    and not (array['admin'] <@ p_roles and p_roles <@ array['admin']) then
    raise exception 'Solo el administrador cambia permisos: no se le puede quitar ni dar a otro rol'
      using errcode = '22023';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo del cambio (3 a 240 caracteres)' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('permisos:' || p_accion, 0));
  for v_fila in
    select * from public.permisos_rol where accion = p_accion order by rol collate "C" for update
  loop
    v_nuevo := v_fila.rol = any (p_roles);
    if v_nuevo is distinct from v_fila.permitido then
      update public.permisos_rol set permitido = v_nuevo, actualizado = now(), actualizado_por = auth.uid()
      where id = v_fila.id;
      insert into public.permisos_historial (rol, accion, antes, despues, motivo, cambiado_por)
      values (v_fila.rol, p_accion, v_fila.permitido, v_nuevo, v_motivo, auth.uid());
      v_cambios := v_cambios + 1;
    end if;
  end loop;
  return v_cambios;
end $$;

revoke all on function public.permisos_erp(), public.guardar_permisos_accion(text, text[], text)
  from public, anon, service_role;
grant execute on function public.permisos_erp(), public.guardar_permisos_accion(text, text[], text)
  to authenticated;

-- ---------------------------------------------------------------------
-- 20261207100300_rol_almacen.sql
-- ---------------------------------------------------------------------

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
      ('20261207100000','permisos_por_accion'),
      ('20261207100100','intentos_denegados'),
      ('20261207100200','pantalla_permisos'),
      ('20261207100300','rol_almacen');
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
