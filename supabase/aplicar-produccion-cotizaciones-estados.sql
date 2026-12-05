-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261206000200_cotizaciones_estados.sql … 20261206000200_cotizaciones_estados.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.crear_borrador_cotizacion_erp(uuid,uuid,uuid,text,integer,text,text,jsonb)') is not null) then
    raise exception 'Falta una migración anterior (20261206000100_cotizaciones_erp). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.guardar_borrador(uuid,uuid,integer,integer,text,text,jsonb)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261206000200_cotizaciones_estados.sql
-- ---------------------------------------------------------------------

-- PT-03.2: estados comerciales, vigencia y versiones de las cotizaciones con líneas.
alter table public.cotizaciones_erp
  add column revision integer not null default 1 check (revision > 0),
  add column reemplazada_por uuid unique references public.cotizaciones_erp(id),
  add column enviada_en timestamptz,
  add column enviada_por uuid references public.perfiles(id),
  add column aprobada_en timestamptz,
  add column aprobada_por uuid references public.perfiles(id),
  add column aprobada_nombre text check (length(aprobada_nombre) between 2 and 120),
  add column aprobada_medio text check (aprobada_medio in ('firma', 'whatsapp', 'correo', 'llamada')),
  add column rechazada_por uuid references public.perfiles(id),
  add constraint cotizaciones_erp_reemplazo check (
    reemplazada_por is null or (reemplazada_por <> id and not presupuesto_global and estado in ('enviada', 'vencida'))
  ),
  add constraint cotizaciones_erp_estados check (
    presupuesto_global or (
      (enviada_en is not null) = (estado <> 'borrador')
      and (enviada_por is not null) = (enviada_en is not null)
      and (aprobada_en is not null) = (estado in ('aprobada', 'convertida'))
      and (aprobada_por is not null) = (aprobada_en is not null)
      and (aprobada_nombre is not null) = (aprobada_en is not null)
      and (aprobada_medio is not null) = (aprobada_en is not null)
      and (rechazada_por is not null) = (estado = 'rechazada')
      and (motivo_rechazo is not null) = (estado = 'rechazada')
    )
  );

create index cotizaciones_erp_vencimiento_idx on public.cotizaciones_erp (vence)
  where estado = 'enviada' and not presupuesto_global and reemplazada_por is null;

-- Se puede retirar una posición de un borrador. Su historia queda en auditoría.
alter table public.cotizacion_lineas_erp add column retirada_en timestamptz;
alter policy cotizacion_lineas_erp_lectura on public.cotizacion_lineas_erp
  using (retirada_en is null and exists (select 1 from public.cotizaciones_erp c where c.id = cotizacion_id));

-- Una solicitud de guardado conserva su resultado aunque la cotización se vuelva a editar.
create table privado.cotizacion_guardados (
  id uuid primary key,
  cotizacion_id uuid not null references public.cotizaciones_erp(id),
  resultado_id uuid not null references public.cotizaciones_erp(id),
  actor_id uuid not null references public.perfiles(id),
  huella bytea not null check (octet_length(huella) = 32)
);
alter table privado.cotizacion_guardados enable row level security;
revoke all on privado.cotizacion_guardados from public, anon, authenticated, service_role;
create trigger auditoria_cotizacion_guardados after insert or update or delete on privado.cotizacion_guardados
  for each row execute function privado.registrar_auditoria();

create or replace function privado.recalcular_cotizacion(p_id uuid) returns void
language plpgsql set search_path = '' as $$
declare
  v_subtotal numeric;
  v_igv numeric;
begin
  select coalesce(sum(l.subtotal), 0), coalesce(sum(l.igv), 0) into v_subtotal, v_igv
  from public.cotizacion_lineas_erp l where l.cotizacion_id = p_id and l.retirada_en is null;
  if v_subtotal + v_igv > 9999999999.99 then
    raise exception 'El total de la cotización está fuera de rango' using errcode = '22023';
  end if;
  update public.cotizaciones_erp set subtotal = v_subtotal, igv = v_igv
  where id = p_id and (subtotal, igv) is distinct from (v_subtotal, v_igv);
end $$;

create function privado.validar_datos_cotizacion(p_vigencia integer, p_condiciones text, p_garantia text, p_lineas jsonb)
returns void language plpgsql set search_path = '' as $$
begin
  if jsonb_typeof(p_lineas) is distinct from 'array' then
    raise exception 'Revisa los datos y el detalle de la cotización' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lineas) not between 1 and 100 then
    raise exception 'Registra entre 1 y 100 líneas de cotización' using errcode = '22023';
  end if;
  if p_vigencia not between 1 and 365 or length(p_condiciones) > 1000 or length(p_garantia) > 500 then
    raise exception 'Revisa la vigencia, las condiciones y la garantía' using errcode = '22023';
  end if;
end $$;

create function privado.guardar_lineas_cotizacion(p_id uuid, p_lineas jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  v_linea jsonb;
  v_orden integer;
  v_producto text;
  v_tipo text;
  v_descripcion text;
  v_unidad text;
  v_cantidad numeric;
begin
  for v_linea, v_orden in select value, ordinality from jsonb_array_elements(p_lineas) with ordinality loop
    v_producto := v_linea->>'producto_id';
    v_tipo := v_linea->>'tipo';
    v_descripcion := btrim(v_linea->>'descripcion');
    v_unidad := btrim(v_linea->>'unidad');
    if jsonb_typeof(v_linea) is distinct from 'object'
      or coalesce(jsonb_typeof(v_linea->'producto_id'), 'null') not in ('null', 'string')
      or (v_producto is null) <> (v_tipo is null)
      or (v_producto is not null and (length(v_producto) not between 1 and 250 or v_tipo not in ('almacenable', 'servicio')))
      or jsonb_typeof(v_linea->'descripcion') is distinct from 'string' or length(v_descripcion) not between 1 and 240
      or v_descripcion !~ '[^[:space:]]'
      or jsonb_typeof(v_linea->'unidad') is distinct from 'string' or length(v_unidad) not between 1 and 12
      or v_unidad !~ '[^[:space:]]'
      or coalesce(v_linea->>'cantidad', '') !~ '^[0-9]{1,5}(\.[0-9]{1,3})?$'
      or coalesce(v_linea->>'precio', '') !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$'
      or coalesce(v_linea->>'descuento', '') !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$'
      or coalesce(v_linea->>'afectacion', '') not in ('gravado', 'exonerado') then
      raise exception 'Revisa la descripción, unidad, cantidad, precio, descuento y afectación de la línea %', v_orden
        using errcode = '22023';
    end if;
    if (v_linea - array['producto_id', 'tipo', 'descripcion', 'unidad', 'cantidad', 'precio', 'descuento', 'afectacion']) <> '{}'::jsonb then
      raise exception 'La línea % contiene datos que no corresponden a una cotización', v_orden using errcode = '22023';
    end if;
    v_cantidad := (v_linea->>'cantidad')::numeric;
    if v_cantidad <= 0 then
      raise exception 'La cantidad de la línea % debe ser mayor que cero', v_orden using errcode = '22023';
    end if;
    if v_producto is not null then
      select btrim(p.nombre), btrim(p.unidad) into v_descripcion, v_unidad from public.productos p
      where p.legacy_id = v_producto and p.tipo = v_tipo and p.activo;
      if not found or length(v_descripcion) not between 1 and 240 or length(v_unidad) not between 1 and 12 then
        raise exception 'El artículo de la línea % ya no está disponible en el catálogo', v_orden using errcode = '22023';
      end if;
    end if;
    insert into public.cotizacion_lineas_erp as l (
      cotizacion_id, orden, producto_id, tipo, descripcion, cantidad, unidad, precio_unitario, descuento, afectacion
    ) values (
      p_id, v_orden, v_producto, v_tipo, v_descripcion, v_cantidad, v_unidad,
      (v_linea->>'precio')::numeric, (v_linea->>'descuento')::numeric, v_linea->>'afectacion'
    )
    on conflict (cotizacion_id, orden) do update set
      producto_id = excluded.producto_id, tipo = excluded.tipo, descripcion = excluded.descripcion,
      cantidad = excluded.cantidad, unidad = excluded.unidad, precio_unitario = excluded.precio_unitario,
      descuento = excluded.descuento, afectacion = excluded.afectacion, retirada_en = null
    where l.retirada_en is not null or
      (l.producto_id, l.tipo, l.descripcion, l.cantidad, l.unidad, l.precio_unitario, l.descuento, l.afectacion)
      is distinct from (excluded.producto_id, excluded.tipo, excluded.descripcion, excluded.cantidad,
        excluded.unidad, excluded.precio_unitario, excluded.descuento, excluded.afectacion);
  end loop;
  update public.cotizacion_lineas_erp set retirada_en = now()
  where cotizacion_id = p_id and orden > jsonb_array_length(p_lineas) and retirada_en is null;
  perform privado.recalcular_cotizacion(p_id);
end $$;

create or replace view public.resumen_cotizaciones_erp with (security_invoker = true) as
select q.id, q.codigo, q.version, q.origen, q.visita_id, q.creada, q.vence, q.estado,
  q.condiciones, q.garantia, q.subtotal, q.igv, q.total, q.presupuesto_global, q.motivo_rechazo,
  coalesce(c.nombre, q.cliente_libre) as cliente, v.placa, detalle.descripcion, detalle.lineas,
  q.revision, q.reemplazada_por, q.enviada_en, q.aprobada_en, q.aprobada_nombre, q.aprobada_medio,
  q.rechazada as rechazada_en
from public.cotizaciones_erp q
left join public.clientes c on c.id = q.cliente_id
left join public.vehiculos v on v.id = q.vehiculo_id
cross join lateral (
  select string_agg(l.descripcion, E'\n' order by l.orden) as descripcion,
    coalesce(jsonb_agg(to_jsonb(l) - 'retirada_en' order by l.orden), '[]'::jsonb) as lineas
  from public.cotizacion_lineas_erp l where l.cotizacion_id = q.id and l.retirada_en is null
) detalle;

create function public.crear_cotizacion(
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

create or replace function public.crear_borrador_cotizacion_erp(
  p_id uuid, p_visita uuid, p_cliente uuid, p_cliente_libre text, p_vigencia integer,
  p_condiciones text, p_garantia text, p_lineas jsonb
) returns uuid language sql security definer set search_path = '' as $$
  select public.crear_cotizacion(p_id, p_visita, p_cliente, p_cliente_libre, p_vigencia, p_condiciones, p_garantia, p_lineas);
$$;

create function privado.bloquear_cotizacion_comercial(p_id uuid) returns public.cotizaciones_erp
language plpgsql set search_path = '' as $$
declare
  v_cotizacion public.cotizaciones_erp;
begin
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

create function public.guardar_borrador(
  p_id uuid, p_solicitud uuid, p_revision integer, p_vigencia integer,
  p_condiciones text, p_garantia text, p_lineas jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_actual public.cotizaciones_erp;
  v_guardado privado.cotizacion_guardados;
  v_vigencia integer := coalesce(p_vigencia, 7);
  v_condiciones text := btrim(coalesce(p_condiciones, ''));
  v_garantia text := btrim(coalesce(p_garantia, ''));
  v_huella bytea;
  v_hoy date;
  v_resultado uuid;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or p_solicitud is null or p_solicitud = p_id or coalesce(p_revision, 0) < 1 then
    raise exception 'Abre la cotización nuevamente antes de guardar' using errcode = '22023';
  end if;
  perform privado.validar_datos_cotizacion(v_vigencia, v_condiciones, v_garantia, p_lineas);
  v_huella := sha256(convert_to(jsonb_build_array(p_revision, v_vigencia, v_condiciones, v_garantia, p_lineas)::text, 'UTF8'));

  perform pg_advisory_xact_lock(hashtextextended('cotizacion-erp:' || p_solicitud::text, 0));
  select * into v_guardado from privado.cotizacion_guardados where id = p_solicitud;
  if found then
    if v_guardado.cotizacion_id = p_id and v_guardado.actor_id = auth.uid() and v_guardado.huella = v_huella then
      return v_guardado.resultado_id;
    end if;
    raise exception 'La solicitud ya corresponde a otro guardado' using errcode = '22023';
  end if;
  if exists (select 1 from public.cotizaciones_erp where id = p_solicitud) then
    raise exception 'La solicitud ya corresponde a otra cotización' using errcode = '22023';
  end if;

  v_actual := privado.bloquear_cotizacion_comercial(p_id);
  if v_actual.estado not in ('borrador', 'enviada', 'vencida') then
    raise exception 'Solo se pueden editar borradores o crear una versión de una cotización enviada o vencida' using errcode = '22023';
  end if;
  if v_actual.revision <> p_revision then
    raise exception 'La cotización cambió. Vuelve a abrirla antes de guardar' using errcode = '22023';
  end if;
  v_hoy := (clock_timestamp() at time zone 'America/Lima')::date;

  if v_actual.estado = 'borrador' then
    v_resultado := p_id;
    update public.cotizaciones_erp set vence = v_hoy + v_vigencia, condiciones = v_condiciones,
      garantia = v_garantia, revision = revision + 1 where id = p_id;
  else
    v_resultado := p_solicitud;
    insert into public.cotizaciones_erp (
      id, numero, version, origen, visita_id, vehiculo_id, cliente_id, cliente_libre, vendedor_id, vence, condiciones, garantia
    ) values (
      v_resultado, v_actual.numero, v_actual.version + 1, v_actual.origen, v_actual.visita_id, v_actual.vehiculo_id,
      v_actual.cliente_id, v_actual.cliente_libre, v_actual.vendedor_id, v_hoy + v_vigencia, v_condiciones, v_garantia
    );
    update public.cotizaciones_erp set reemplazada_por = v_resultado, revision = revision + 1,
      estado = case when vence < v_hoy then 'vencida' else estado end where id = p_id;
  end if;
  perform privado.guardar_lineas_cotizacion(v_resultado, p_lineas);
  insert into privado.cotizacion_guardados (id, cotizacion_id, resultado_id, actor_id, huella)
    values (p_solicitud, p_id, v_resultado, auth.uid(), v_huella);
  return v_resultado;
end $$;

create function public.enviar_cotizacion(p_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_cotizacion public.cotizaciones_erp;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  v_cotizacion := privado.bloquear_cotizacion_comercial(p_id);
  if v_cotizacion.estado = 'enviada' and v_cotizacion.enviada_por = auth.uid() then return p_id; end if;
  if v_cotizacion.estado <> 'borrador' then
    raise exception 'Solo puedes enviar un borrador' using errcode = '22023';
  end if;
  if v_cotizacion.vence < (clock_timestamp() at time zone 'America/Lima')::date then
    raise exception 'La vigencia del borrador terminó. Actualízala antes de enviar' using errcode = '22023';
  end if;
  update public.cotizaciones_erp set estado = 'enviada', enviada_en = clock_timestamp(),
    enviada_por = auth.uid(), revision = revision + 1 where id = p_id;
  return p_id;
end $$;

create function privado.validar_respuesta_cotizacion(p_cotizacion public.cotizaciones_erp) returns void
language plpgsql set search_path = '' as $$
begin
  if p_cotizacion.estado = 'vencida' or (p_cotizacion.estado = 'enviada' and
      p_cotizacion.vence < (clock_timestamp() at time zone 'America/Lima')::date) then
    raise exception 'La cotización está vencida. Crea una nueva versión antes de continuar' using errcode = '22023';
  end if;
  if p_cotizacion.estado <> 'enviada' then
    raise exception 'Solo puedes aprobar o rechazar una cotización enviada' using errcode = '22023';
  end if;
end $$;

create function public.aprobar_cotizacion(p_id uuid, p_nombre text, p_medio text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_cotizacion public.cotizaciones_erp;
  v_nombre text := btrim(coalesce(p_nombre, ''));
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_nombre) not between 2 and 120 or v_nombre !~ '[^[:space:]]' then
    raise exception 'Escribe quién aprobó la cotización (2 a 120 caracteres)' using errcode = '22023';
  end if;
  if coalesce(p_medio, '') not in ('firma', 'whatsapp', 'correo', 'llamada') then
    raise exception 'Selecciona el medio por el que se aprobó la cotización' using errcode = '22023';
  end if;
  v_cotizacion := privado.bloquear_cotizacion_comercial(p_id);
  if v_cotizacion.estado = 'aprobada' and v_cotizacion.aprobada_por = auth.uid() and
      v_cotizacion.aprobada_nombre = v_nombre and v_cotizacion.aprobada_medio = p_medio then return p_id; end if;
  perform privado.validar_respuesta_cotizacion(v_cotizacion);
  update public.cotizaciones_erp set estado = 'aprobada', aprobada_en = clock_timestamp(), aprobada_por = auth.uid(),
    aprobada_nombre = v_nombre, aprobada_medio = p_medio, revision = revision + 1 where id = p_id;
  return p_id;
end $$;

create function public.rechazar_cotizacion(p_id uuid, p_motivo text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_cotizacion public.cotizaciones_erp;
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 or v_motivo !~ '[^[:space:]]' then
    raise exception 'Escribe el motivo del rechazo (3 a 240 caracteres)' using errcode = '22023';
  end if;
  v_cotizacion := privado.bloquear_cotizacion_comercial(p_id);
  if v_cotizacion.estado = 'rechazada' and v_cotizacion.rechazada_por = auth.uid() and
      v_cotizacion.motivo_rechazo = v_motivo then return p_id; end if;
  perform privado.validar_respuesta_cotizacion(v_cotizacion);
  update public.cotizaciones_erp set estado = 'rechazada', rechazada = clock_timestamp(), rechazada_por = auth.uid(),
    motivo_rechazo = v_motivo, revision = revision + 1 where id = p_id;
  return p_id;
end $$;

create function public.vencer_cotizaciones(p_id uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_cantidad integer;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  update public.cotizaciones_erp set estado = 'vencida', revision = revision + 1
  where estado = 'enviada' and not presupuesto_global and reemplazada_por is null
    and vence < (statement_timestamp() at time zone 'America/Lima')::date and (p_id is null or id = p_id);
  get diagnostics v_cantidad = row_count;
  return v_cantidad;
end $$;

revoke all on function privado.recalcular_cotizacion(uuid), privado.validar_datos_cotizacion(integer, text, text, jsonb),
  privado.guardar_lineas_cotizacion(uuid, jsonb), privado.bloquear_cotizacion_comercial(uuid),
  privado.validar_respuesta_cotizacion(public.cotizaciones_erp) from public, anon, authenticated, service_role;

revoke all on function public.crear_cotizacion(uuid, uuid, uuid, text, integer, text, text, jsonb),
  public.crear_borrador_cotizacion_erp(uuid, uuid, uuid, text, integer, text, text, jsonb),
  public.guardar_borrador(uuid, uuid, integer, integer, text, text, jsonb), public.enviar_cotizacion(uuid),
  public.aprobar_cotizacion(uuid, text, text), public.rechazar_cotizacion(uuid, text), public.vencer_cotizaciones(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.crear_cotizacion(uuid, uuid, uuid, text, integer, text, text, jsonb),
  public.crear_borrador_cotizacion_erp(uuid, uuid, uuid, text, integer, text, text, jsonb),
  public.guardar_borrador(uuid, uuid, integer, integer, text, text, jsonb), public.enviar_cotizacion(uuid),
  public.aprobar_cotizacion(uuid, text, text), public.rechazar_cotizacion(uuid, text), public.vencer_cotizaciones(uuid)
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
      ('20261206000200','cotizaciones_estados');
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
