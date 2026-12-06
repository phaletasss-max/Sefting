-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261207050500_cancelacion_ot_cotizaciones.sql … 20261207050500_cancelacion_ot_cotizaciones.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.exportar_kardex_erp(text,text)') is not null) then
    raise exception 'Falta una migración anterior (20261207050400_exportaciones_erp). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('privado.validar_ot_no_cancelada(uuid)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207050500_cancelacion_ot_cotizaciones.sql
-- ---------------------------------------------------------------------

-- PT-21.2 y PT-03.4: cancelar una orden aplica las reglas comerciales de sus cotizaciones.
-- Los flujos que cambian una visita y su orden toman el bloqueo de la visita primero.
create function privado.bloquear_visita_de_ot(p_orden uuid) returns public.visitas
language plpgsql set search_path = '' as $$
declare
  v_visita public.visitas;
begin
  select v.* into v_visita
  from public.visitas v
  where v.id = (select o.visita_id from public.ordenes_trabajo o where o.id = p_orden)
  for no key update;
  if not found then
    raise exception 'Orden de trabajo no encontrada' using errcode = '22023';
  end if;
  return v_visita;
end $$;

-- El llamador ya tiene bloqueada la visita. Una cancelación concurrente espera ese bloqueo.
create function privado.validar_ot_no_cancelada(p_visita uuid) returns void
language plpgsql set search_path = '' as $$
declare
  v_codigo text;
begin
  select codigo into v_codigo from public.ordenes_trabajo where visita_id = p_visita and estado = 'cancelado';
  if found then
    raise exception 'La orden de trabajo % está cancelada', v_codigo using errcode = '22023';
  end if;
end $$;

create or replace function public.cancelar_ot(p_orden uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := coalesce(privado.rol_sistema(), '');
  v_orden public.ordenes_trabajo;
  v_visita public.visitas;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_fecha timestamptz;
  v_rechazo text;
begin
  if v_rol not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo de la cancelación (3 a 240 caracteres)' using errcode = '22023';
  end if;
  v_visita := privado.bloquear_visita_de_ot(p_orden);
  select * into v_orden from public.ordenes_trabajo where id = p_orden for no key update;
  if not found then
    raise exception 'Orden de trabajo no encontrada' using errcode = '22023';
  end if;
  if v_visita.salida is not null or v_orden.estado in ('terminado', 'entregado', 'cancelado') then
    raise exception 'La orden % ya no se puede cancelar', v_orden.codigo using errcode = '22023';
  end if;
  if v_rol <> 'admin' and v_orden.estado not in ('pendiente', 'en_diagnostico', 'esperando_aprobacion') then
    raise exception 'Con el trabajo aprobado o en curso, solo administración cancela la orden' using errcode = '42501';
  end if;
  if exists (select 1 from public.ventas_taller where visita_id = v_visita.id and anulada is null) then
    raise exception 'La orden tiene una venta vigente. Anula la venta antes de cancelar' using errcode = '22023';
  end if;
  v_fecha := clock_timestamp();
  v_rechazo := 'Orden cancelada: ' || v_motivo;
  update public.cotizaciones_erp
  set estado = 'rechazada', rechazada = v_fecha, motivo_rechazo = v_rechazo,
      rechazada_por = auth.uid(), revision = revision + 1
  where visita_id = v_visita.id and (
    (presupuesto_global and estado in ('enviada', 'aprobada'))
    or (not presupuesto_global and estado = 'enviada' and reemplazada_por is null
        and vence >= (v_fecha at time zone 'America/Lima')::date)
  );

  -- La aprobación comercial se conserva como historial y deja de autorizar trabajo o venta.
  if v_visita.cotizacion_aprobada_id is not null then
    update public.visitas set cotizacion_aprobada_id = null where id = v_visita.id;
  end if;
  perform set_config('sefting.ot_nota', v_motivo, true);
  update public.ordenes_trabajo set estado = 'cancelado', estado_desde = now(), cancelada = now(),
    cancelada_por = auth.uid(), motivo_cancelacion = v_motivo
  where id = p_orden;
end $$;

create or replace function public.cambiar_estado_ot(p_orden uuid, p_estado text, p_nota text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := coalesce(privado.rol_sistema(), '');
  v_orden public.ordenes_trabajo;
  v_visita public.visitas;
  v_nota text := nullif(btrim(coalesce(p_nota, '')), '');
  v_asignado boolean;
begin
  if v_rol not in ('admin', 'vendedor', 'mecanico') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_nota) > 500 then
    raise exception 'La nota admite hasta 500 caracteres' using errcode = '22023';
  end if;
  v_visita := privado.bloquear_visita_de_ot(p_orden);
  select * into v_orden from public.ordenes_trabajo where id = p_orden for no key update;
  if not found then
    raise exception 'Orden de trabajo no encontrada' using errcode = '22023';
  end if;
  v_asignado := privado.mecanico_de_ot(p_orden);
  if v_rol = 'mecanico' and not v_asignado then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if v_visita.salida is not null or v_orden.estado in ('terminado', 'entregado', 'cancelado') then
    raise exception 'La orden % ya no admite cambios de estado', v_orden.codigo using errcode = '22023';
  end if;
  perform set_config('sefting.ot_nota', coalesce(v_nota, ''), true);

  if p_estado = 'en_diagnostico' and v_orden.estado = 'pendiente' then
    null;
  elsif p_estado = 'esperando_repuestos' and v_orden.estado = 'en_reparacion' then
    if v_nota is null then
      raise exception 'Indica qué repuestos se esperan' using errcode = '22023';
    end if;
  elsif p_estado = 'en_reparacion' and v_orden.estado = 'esperando_repuestos' then
    null;
  elsif p_estado = 'control_calidad' and v_orden.estado = 'en_reparacion' then
    if v_visita.estado <> 'en_proceso' then
      raise exception 'Asigna el mecánico y genera la orden antes del control de calidad' using errcode = '22023';
    end if;
  elsif p_estado = 'en_reparacion' and v_orden.estado = 'control_calidad' then
    if v_rol = 'mecanico' then
      raise exception 'Solo quien controla la calidad devuelve la orden a reparación' using errcode = '42501';
    end if;
    if v_nota is null then
      raise exception 'Indica qué se debe corregir' using errcode = '22023';
    end if;
  elsif p_estado = 'terminado' and v_orden.estado = 'control_calidad' then
    if v_rol = 'mecanico' then
      raise exception 'Solo quien controla la calidad da por terminada la orden' using errcode = '42501';
    end if;
    perform public.avanzar_visita(jsonb_build_object('id', v_visita.id, 'estado', 'listo'));
    return;
  elsif p_estado = 'esperando_aprobacion' then
    raise exception 'Registra la cotización para pasar a Esperando aprobación' using errcode = '22023';
  elsif p_estado = 'entregado' then
    raise exception 'Registra la entrega con el acta de salida' using errcode = '22023';
  elsif p_estado = 'cancelado' then
    raise exception 'Usa la cancelación de la orden, con su motivo' using errcode = '22023';
  else
    raise exception 'No se puede pasar de % a %', v_orden.estado, coalesce(p_estado, 'un estado vacío')
      using errcode = '22023';
  end if;
  update public.ordenes_trabajo set estado = p_estado, estado_desde = now() where id = p_orden;
end $$;

create or replace function public.asignar_mecanicos_ot(p_orden uuid, p_mecanicos uuid[], p_responsable uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_orden public.ordenes_trabajo;
  v_visita public.visitas;
  v_lista uuid[] := coalesce((select array_agg(distinct m) from unnest(p_mecanicos) m where m is not null), '{}');
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  v_visita := privado.bloquear_visita_de_ot(p_orden);
  select * into v_orden from public.ordenes_trabajo where id = p_orden for no key update;
  if not found then
    raise exception 'Orden de trabajo no encontrada' using errcode = '22023';
  end if;
  if v_visita.salida is not null or v_orden.estado in ('terminado', 'entregado', 'cancelado') then
    raise exception 'La orden % ya no admite cambios de mecánicos', v_orden.codigo using errcode = '22023';
  end if;
  if cardinality(v_lista) > 6 then
    raise exception 'Asigna hasta 6 mecánicos por orden' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_lista) m where not exists (
      select 1 from public.perfiles p where p.id = m and p.rol = 'mecanico' and p.activo)) then
    raise exception 'Selecciona mecánicos activos' using errcode = '22023';
  end if;
  if (cardinality(v_lista) = 0) <> (p_responsable is null)
     or (p_responsable is not null and not p_responsable = any (v_lista)) then
    raise exception 'Elige al responsable entre los mecánicos asignados' using errcode = '22023';
  end if;
  if p_responsable is null and v_visita.estado = 'en_proceso' then
    raise exception 'Una orden en curso necesita un mecánico responsable' using errcode = '22023';
  end if;

  update public.ot_mecanicos set responsable = false
  where orden_id = p_orden and responsable and mecanico_id is distinct from p_responsable;
  update public.ot_mecanicos set retirado = now(), retirado_por = auth.uid()
  where orden_id = p_orden and retirado is null and not (mecanico_id = any (v_lista));
  insert into public.ot_mecanicos (orden_id, mecanico_id, asignado_por)
  select p_orden, m, auth.uid() from unnest(v_lista) m
  where not exists (select 1 from public.ot_mecanicos x where x.orden_id = p_orden and x.mecanico_id = m
                    and x.retirado is null);
  update public.ot_mecanicos set responsable = true
  where orden_id = p_orden and mecanico_id = p_responsable and retirado is null and not responsable;
  update public.ordenes_trabajo set operador_id = p_responsable
  where id = p_orden and operador_id is distinct from p_responsable;
  update public.visitas set operador_id = p_responsable
  where id = v_visita.id and operador_id is distinct from p_responsable;
end $$;

create or replace function public.registrar_control_calidad(p_orden uuid, p_items jsonb, p_observacion text, p_firma boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := coalesce(privado.rol_sistema(), '');
  v_orden public.ordenes_trabajo;
  v_visita public.visitas;
  v_observacion text := nullif(btrim(coalesce(p_observacion, '')), '');
  v_items jsonb := '[]'::jsonb;
  v_punto public.control_calidad_puntos;
  v_item jsonb;
  v_fallas text[] := '{}';
  v_nota text;
  v_id uuid;
  v_resultado text;
begin
  if v_rol not in ('admin', 'vendedor') then
    raise exception 'Solo administración o ventas registran el control de calidad' using errcode = '42501';
  end if;
  if p_firma is distinct from true then
    raise exception 'Confirma con tu firma que revisaste el vehículo' using errcode = '22023';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or length(v_observacion) > 500 then
    raise exception 'Revisa los puntos del control de calidad' using errcode = '22023';
  end if;
  v_visita := privado.bloquear_visita_de_ot(p_orden);
  select * into v_orden from public.ordenes_trabajo where id = p_orden for no key update;
  if not found then
    raise exception 'Orden de trabajo no encontrada' using errcode = '22023';
  end if;
  if v_visita.estado <> 'en_proceso' or v_orden.estado not in ('en_reparacion', 'control_calidad') then
    raise exception 'La orden % no está lista para el control de calidad', v_orden.codigo using errcode = '22023';
  end if;
  if (select count(*) from jsonb_array_elements(p_items)) <>
     (select count(*) from public.control_calidad_puntos where activo) then
    raise exception 'Completa todos los puntos del control de calidad' using errcode = '22023';
  end if;
  for v_punto in select * from public.control_calidad_puntos where activo order by orden, descripcion loop
    select e into v_item from jsonb_array_elements(p_items) e where e->>'punto_id' = v_punto.id::text limit 1;
    if v_item is null or jsonb_typeof(v_item->'ok') is distinct from 'boolean' then
      raise exception 'Completa todos los puntos del control de calidad' using errcode = '22023';
    end if;
    v_nota := nullif(btrim(coalesce(v_item->>'nota', '')), '');
    if length(v_nota) > 300 then
      raise exception 'La nota de cada punto admite hasta 300 caracteres' using errcode = '22023';
    end if;
    if not (v_item->>'ok')::boolean then
      if v_nota is null then
        raise exception 'Describe qué falla en «%»', v_punto.descripcion using errcode = '22023';
      end if;
      v_fallas := v_fallas || (v_punto.descripcion || ': ' || v_nota);
    end if;
    v_items := v_items || jsonb_build_array(jsonb_build_object('punto_id', v_punto.id,
      'descripcion', v_punto.descripcion, 'ok', (v_item->>'ok')::boolean, 'nota', v_nota));
  end loop;

  v_resultado := case when cardinality(v_fallas) = 0 then 'aprobado' else 'rechazado' end;
  insert into public.ot_controles_calidad (orden_id, resultado, items, observacion, controlado_por, firmante_nombre)
  select p_orden, v_resultado, v_items, v_observacion, p.id, p.nombre from public.perfiles p where p.id = auth.uid()
  returning id into v_id;

  if v_resultado = 'aprobado' then
    if v_orden.estado = 'en_reparacion' then
      perform set_config('sefting.ot_nota', 'Pasa a control de calidad', true);
      update public.ordenes_trabajo set estado = 'control_calidad', estado_desde = now() where id = p_orden;
    end if;
    update public.ordenes_trabajo set calidad_aprobada_id = v_id where id = p_orden;
    perform set_config('sefting.ot_nota', 'Control de calidad aprobado' ||
      coalesce(': ' || v_observacion, ''), true);
    perform public.avanzar_visita(jsonb_build_object('id', v_visita.id, 'estado', 'listo'));
  else
    perform set_config('sefting.ot_nota', 'Control de calidad observado. Corregir: ' ||
      array_to_string(v_fallas, '; '), true);
    if v_orden.estado = 'control_calidad' then
      update public.ordenes_trabajo set estado = 'en_reparacion', estado_desde = now() where id = p_orden;
    else
      perform privado.registrar_evento_ot(p_orden, 'nota', current_setting('sefting.ot_nota', true));
      perform set_config('sefting.ot_nota', '', true);
    end if;
  end if;
  return v_resultado;
end $$;

-- Los flujos comerciales bloquean la visita antes de editar o crear sus cotizaciones.
create or replace function privado.bloquear_cotizacion_comercial(p_id uuid) returns public.cotizaciones_erp
language plpgsql set search_path = '' as $$
declare
  v_visita public.visitas;
  v_cotizacion public.cotizaciones_erp;
begin
  v_visita := privado.bloquear_visita_cotizacion(p_id);
  perform privado.validar_ot_no_cancelada(v_visita.id);
  select * into v_cotizacion from public.cotizaciones_erp where id = p_id for update;
  if not found then raise exception 'Cotización no encontrada' using errcode = '22023'; end if;
  if v_cotizacion.presupuesto_global then
    raise exception 'Gestiona el presupuesto global desde la visita' using errcode = '22023';
  end if;
  if v_cotizacion.reemplazada_por is not null then
    raise exception 'La cotización tiene una versión posterior. Abre la versión vigente' using errcode = '22023';
  end if;
  return v_cotizacion;
end $$;

create or replace function public.crear_cotizacion(
  p_id uuid, p_visita uuid, p_cliente uuid, p_cliente_libre text, p_vigencia integer,
  p_condiciones text, p_garantia text, p_lineas jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_visita public.visitas;
  v_existente public.cotizaciones_erp;
  v_nombre text := nullif(btrim(p_cliente_libre), '');
  v_vigencia integer := coalesce(p_vigencia, 7);
  v_condiciones text := btrim(coalesce(p_condiciones, ''));
  v_garantia text := btrim(coalesce(p_garantia, ''));
  v_solicitud jsonb;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null then
    raise exception 'Revisa los datos y el detalle de la cotización' using errcode = '22023';
  end if;
  perform privado.validar_datos_cotizacion(v_vigencia, v_condiciones, v_garantia, p_lineas);
  if (p_visita is not null and (p_cliente is not null or v_nombre is not null))
    or (p_visita is null and ((p_cliente is null) = (v_nombre is null)))
    or length(v_nombre) not between 2 and 120 then
    raise exception 'Selecciona un cliente o escribe su nombre para mostrador' using errcode = '22023';
  end if;

  v_solicitud := jsonb_build_object('visita', p_visita, 'cliente', p_cliente, 'cliente_libre', v_nombre,
    'vigencia', v_vigencia, 'condiciones', v_condiciones, 'garantia', v_garantia, 'lineas', p_lineas);
  perform pg_advisory_xact_lock(hashtextextended('cotizacion-erp:' || p_id::text, 0));
  select * into v_existente from public.cotizaciones_erp where id = p_id;
  if found then
    if v_existente.vendedor_id = auth.uid() and v_existente.solicitud = v_solicitud then return p_id; end if;
    raise exception 'La solicitud ya corresponde a otra cotización' using errcode = '22023';
  end if;
  if exists (select 1 from privado.cotizacion_guardados where id = p_id) then
    raise exception 'La solicitud ya corresponde a otro guardado' using errcode = '22023';
  end if;

  if p_visita is not null then
    select * into v_visita from public.visitas where id = p_visita and salida is null
      and estado in ('ingresado', 'cotizado') for share;
    if not found then
      raise exception 'La visita debe estar ingresada o cotizada y seguir abierta' using errcode = '22023';
    end if;
    perform privado.validar_ot_no_cancelada(v_visita.id);
  elsif p_cliente is not null then
    perform 1 from public.clientes where id = p_cliente and activo for share;
    if not found then raise exception 'Selecciona un cliente activo' using errcode = '22023'; end if;
  end if;

  insert into public.cotizaciones_erp (
    id, origen, visita_id, vehiculo_id, cliente_id, cliente_libre, vendedor_id, vence, condiciones, garantia, solicitud
  ) values (
    p_id, case when p_visita is null then 'mostrador' else 'taller' end, p_visita,
    v_visita.vehiculo_id, coalesce(v_visita.cliente_id, p_cliente), v_nombre, auth.uid(),
    (now() at time zone 'America/Lima')::date + v_vigencia, v_condiciones, v_garantia, v_solicitud
  );
  perform privado.guardar_lineas_cotizacion(p_id, p_lineas);
  return p_id;
end $$;

create or replace function public.editar_cotizacion(p_visita uuid, p_descripcion text, p_subtotal numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := coalesce(privado.rol_sistema(), '');
  v_visita public.visitas;
  v_cotizacion public.cotizaciones_erp;
  v_descripcion text := btrim(coalesce(p_descripcion, ''));
begin
  if v_rol not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_descripcion) not between 2 and 1000 or p_subtotal is null
    or p_subtotal not between 0 and 8474576271.17 or scale(p_subtotal) > 2 then
    raise exception 'Revisa la descripción y el subtotal' using errcode = '22023';
  end if;
  select * into v_visita from public.visitas where id = p_visita for update;
  if not found then
    raise exception 'Visita no encontrada' using errcode = '22023';
  end if;
  perform privado.validar_ot_no_cancelada(v_visita.id);
  select * into v_cotizacion from public.cotizaciones_erp where visita_id = p_visita and presupuesto_global for update;
  if not found or v_cotizacion.rechazada is not null then
    raise exception 'La visita no tiene una cotización vigente' using errcode = '22023';
  end if;
  if exists (select 1 from public.ventas_taller where visita_id = p_visita and anulada is null) then
    raise exception 'La cotización ya tiene una venta. Anula la venta para corregirla' using errcode = '22023';
  end if;
  if v_visita.estado not in ('cotizado', 'aprobado') and v_rol <> 'admin' then
    raise exception 'Con el trabajo en curso, solo administración corrige la cotización' using errcode = '42501';
  end if;
  update public.cotizacion_lineas_erp
  set descripcion = v_descripcion, precio_unitario = round(p_subtotal * 1.18, 2)
  where cotizacion_id = v_cotizacion.id and orden = 1;
  perform privado.recalcular_cotizacion(v_cotizacion.id);
  if v_visita.estado = 'aprobado' then
    update public.cotizaciones_erp set estado = 'enviada' where id = v_cotizacion.id;
    update public.visitas set estado = 'cotizado' where id = p_visita;
  end if;
end $$;

create or replace function public.avanzar_visita(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  visita public.visitas;
  rol text;
  siguiente text;
  km integer;
  asignado uuid;
  garantia integer;
  v_acta jsonb;
  v_cotizacion uuid;
  v_subtotal numeric;
  v_descripcion text;
begin
  rol := coalesce(privado.rol_sistema(), '');
  if rol not in ('admin', 'vendedor', 'mecanico') then
    raise exception 'Operación no autorizada' using errcode = '42501';
  end if;
  select * into strict visita from public.visitas where id = (p->>'id')::uuid for no key update;
  siguiente := p->>'estado';
  if rol = 'mecanico' and (visita.operador_id is distinct from auth.uid() or siguiente is distinct from 'listo') then
    raise exception 'Operación no autorizada' using errcode = '42501';
  end if;
  perform privado.validar_ot_no_cancelada(visita.id);

  if siguiente = 'cotizado' and visita.estado = 'ingresado' then
    if exists (
      select 1 from public.cotizaciones_erp q
      where q.visita_id = visita.id and not q.presupuesto_global and q.reemplazada_por is null
        and q.estado in ('enviada', 'aprobada', 'convertida')
    ) then
      raise exception 'La visita ya tiene una cotización con líneas. Gestiona esa cotización desde su detalle' using errcode = '22023';
    end if;
    v_descripcion := btrim(p->>'descripcion');
    if coalesce(length(v_descripcion), 0) not between 2 and 1000 then
      raise exception 'Descripción inválida' using errcode = '22023';
    end if;
    if coalesce(p->>'subtotal', '') !~ '^[0-9]{1,10}(\.[0-9]+)?$' then
      raise exception 'Revisa el subtotal del presupuesto' using errcode = '22023';
    end if;
    v_subtotal := round((p->>'subtotal')::numeric, 2);
    if v_subtotal > 8474576271.17 then
      raise exception 'El subtotal del presupuesto está fuera de rango' using errcode = '22023';
    end if;
    insert into public.cotizaciones_erp (
      origen, visita_id, vehiculo_id, cliente_id, vendedor_id, estado, presupuesto_global
    ) values ('taller', visita.id, visita.vehiculo_id, visita.cliente_id, auth.uid(), 'enviada', true)
      returning id into v_cotizacion;
    insert into public.cotizacion_lineas_erp (cotizacion_id, orden, descripcion, cantidad, unidad, precio_unitario, afectacion)
    values (v_cotizacion, 1, v_descripcion, 1, 'NIU', round(v_subtotal * 1.18, 2), 'gravado');
    perform privado.recalcular_cotizacion(v_cotizacion);
  elsif siguiente = 'aprobado' and visita.estado = 'cotizado' then
    update public.cotizaciones_erp set estado = 'aprobada'
    where visita_id = visita.id and presupuesto_global and estado = 'enviada';
    if not found then raise exception 'Registra la aprobación desde el detalle de la cotización' using errcode = '22023'; end if;
  elsif siguiente = 'en_proceso' and visita.estado = 'aprobado' then
    if coalesce(length(trim(p->>'instrucciones')), 0) not between 2 and 1000 then
      raise exception 'Instrucciones inválidas' using errcode = '22023';
    end if;
    asignado := (p->>'operador_id')::uuid;
    garantia := coalesce((p->>'garantia_dias')::int, 0);
    if not exists(select 1 from public.perfiles p_mech where p_mech.id = asignado and p_mech.activo and p_mech.rol = 'mecanico') then
      raise exception 'Operador inválido' using errcode = '22023';
    end if;
    if not exists (
      select 1 from public.cotizaciones_erp q where q.visita_id = visita.id
        and ((q.presupuesto_global and q.estado = 'aprobada' and visita.cotizacion_aprobada_id is null)
          or (q.id = visita.cotizacion_aprobada_id and q.estado in ('aprobada', 'convertida')))
    ) then
      raise exception 'La visita necesita una cotización aprobada antes de generar la orden' using errcode = '22023';
    end if;
    insert into public.ordenes_trabajo (visita_id, vehiculo_id, cliente_id, operador_id, descripcion, placa, garantia_dias)
    select visita.id, visita.vehiculo_id, visita.cliente_id, asignado, trim(p->>'instrucciones'), v.placa, garantia
    from public.vehiculos v where v.id = visita.vehiculo_id;
    if not exists (select 1 from public.ordenes_trabajo o where o.visita_id = visita.id and o.operador_id = asignado) then
      raise exception 'No se pudo generar la orden para el vehículo de la visita' using errcode = '22023';
    end if;
    update public.visitas set operador_id = asignado where id = visita.id;
  elsif siguiente = 'listo' and visita.estado = 'en_proceso' then
    update public.ordenes_trabajo set finalizada = now() where visita_id = visita.id;
  elsif siguiente = 'entregado' and visita.estado = 'listo' then
    km := (p->>'kilometraje')::int;
    if km is null or km < visita.kilometraje then raise exception 'Kilometraje inválido' using errcode = '22023'; end if;
    v_acta := privado.datos_acta(p, 'salida');
    insert into public.actas (visita_id, vehiculo_id, cliente_id, tipo, kilometraje, combustible, observaciones,
      revision, firmante_nombre, firmante_documento, firmante_calidad, conforme, observacion_cliente, registrada_por)
    values (visita.id, visita.vehiculo_id, visita.cliente_id, 'salida', km, v_acta->>'combustible', left(coalesce(p->>'observaciones',''),2000),
      v_acta->'revision', v_acta->>'firmante_nombre', v_acta->>'firmante_documento', v_acta->>'firmante_calidad',
      (v_acta->>'conforme')::boolean, v_acta->>'observacion_cliente', auth.uid());
    update public.vehiculos set kilometraje = km where id = visita.vehiculo_id;
    update public.ordenes_trabajo set garantia_hasta = (now() at time zone 'America/Lima')::date + garantia_dias
    where visita_id = visita.id and garantia_dias > 0;
    update public.visitas set salida = now() where id = visita.id;
  else
    raise exception 'Transición inválida' using errcode = '22023';
  end if;
  update public.visitas set estado = siguiente where id = visita.id;
end $$;

revoke all on function privado.bloquear_visita_de_ot(uuid), privado.validar_ot_no_cancelada(uuid),
  privado.bloquear_cotizacion_comercial(uuid) from public, anon, authenticated, service_role;

revoke all on function public.cancelar_ot(uuid, text), public.cambiar_estado_ot(uuid, text, text),
  public.asignar_mecanicos_ot(uuid, uuid[], uuid), public.registrar_control_calidad(uuid, jsonb, text, boolean),
  public.crear_cotizacion(uuid, uuid, uuid, text, integer, text, text, jsonb),
  public.editar_cotizacion(uuid, text, numeric), public.avanzar_visita(jsonb) from public, anon, service_role;
grant execute on function public.cancelar_ot(uuid, text), public.cambiar_estado_ot(uuid, text, text),
  public.asignar_mecanicos_ot(uuid, uuid[], uuid), public.registrar_control_calidad(uuid, jsonb, text, boolean),
  public.crear_cotizacion(uuid, uuid, uuid, text, integer, text, text, jsonb),
  public.editar_cotizacion(uuid, text, numeric), public.avanzar_visita(jsonb) to authenticated;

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
      ('20261207050500','cancelacion_ot_cotizaciones');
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
