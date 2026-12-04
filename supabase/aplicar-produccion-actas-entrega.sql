-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (2 archivos)
-- 20261203002200_actas_revision.sql … 20261203002300_entrega_con_saldo.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.dashboard_erp(text, integer)') is not null) then
    raise exception 'Falta una migración anterior (20261203002100_dashboard_anio). Aplica primero las migraciones previas.';
  end if;
  if (to_regprocedure('public.acta_visita_erp(uuid)') is not null or to_regclass('public.autorizaciones_entrega') is not null or exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'actas' and column_name = 'revision')) then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261203002200_actas_revision.sql
-- ---------------------------------------------------------------------

-- Actas de ingreso y de salida con revisión del vehículo y conformidad del cliente.
--   · Cada acta guarda la revisión del vehículo (pintura, parabrisas, aros, llantas…), el nivel de
--     combustible, los objetos que se dejan y quién firma por el cliente: propietario, encargado,
--     conductor o representante de la empresa.
--   · El acta de salida es también el acta de conformidad: el cliente declara recibir el vehículo
--     con los trabajos y productos detallados, conforme o con observaciones.
--   · Un acta registrada antes de este cambio puede completarse una sola vez (completar_acta).
--   · acta_visita_erp reúne en una lectura lo necesario para imprimir el acta.

alter table public.actas
  add column revision jsonb not null default '{}'::jsonb,
  add column firmante_nombre text,
  add column firmante_documento text,
  add column firmante_calidad text,
  add column conforme boolean,
  add column observacion_cliente text,
  add column registrada_por uuid references public.perfiles(id),
  add constraint actas_firmante check (
    (firmante_nombre is null or length(firmante_nombre) between 2 and 120)
    and (firmante_documento is null or firmante_documento ~ '^[0-9A-Z-]{6,15}$')
    and (firmante_calidad is null or firmante_calidad in ('propietario', 'encargado', 'conductor', 'representante'))
    and (observacion_cliente is null or length(observacion_cliente) between 1 and 500)
  ),
  add constraint actas_conformidad check (tipo = 'salida' or (conforme is null and observacion_cliente is null));

-- ---------------------------------------------------------------- Validación
-- Revisión: cada punto del vehículo queda «bien», «danado» o «falta»; si algo no está bien, se
-- describe en «detalle».
create function privado.revision_acta(p jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  v_puntos constant text[] := array['pintura', 'parabrisas', 'lunas', 'espejos', 'luces', 'aros', 'tapas',
    'llantas', 'repuesto', 'herramientas', 'plumillas', 'radio', 'tapiz'];
  v_items jsonb;
  v_detalle text;
  v_objetos text;
  v_llaves text;
begin
  if p is null or p = '{}'::jsonb or jsonb_typeof(p) = 'null' then
    return '{}'::jsonb;
  end if;
  if jsonb_typeof(p) <> 'object' or jsonb_typeof(p->'items') is distinct from 'object' then
    raise exception 'Revisión del vehículo inválida' using errcode = '22023';
  end if;
  v_items := p->'items';
  if (select count(*) from jsonb_object_keys(v_items)) <> cardinality(v_puntos)
     or exists (
       select 1 from jsonb_each(v_items) e
       where not (e.key = any (v_puntos)) or jsonb_typeof(e.value) <> 'string'
         or e.value #>> '{}' not in ('bien', 'danado', 'falta')
     ) then
    raise exception 'Revisa todos los puntos del vehículo' using errcode = '22023';
  end if;
  v_detalle := btrim(coalesce(p->>'detalle', ''));
  v_objetos := btrim(coalesce(p->>'objetos', ''));
  v_llaves := btrim(coalesce(p->>'llaves', ''));
  if length(v_detalle) > 1000 or length(v_objetos) > 500 or v_llaves !~ '^([0-9]{1,2})?$' then
    raise exception 'Revisión del vehículo inválida' using errcode = '22023';
  end if;
  if v_detalle = '' and exists (select 1 from jsonb_each_text(v_items) e where e.value <> 'bien') then
    raise exception 'Describe los daños o faltantes marcados' using errcode = '22023';
  end if;
  return jsonb_build_object('items', v_items, 'detalle', v_detalle, 'objetos', v_objetos,
    'llaves', nullif(v_llaves, '')::integer);
end $$;

-- Datos de un acta: combustible, revisión, firmante del cliente y, en la salida, la conformidad.
create function privado.datos_acta(p jsonb, p_tipo text) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  v_combustible text := nullif(btrim(coalesce(p->>'combustible', '')), '');
  v_nombre text := nullif(btrim(coalesce(p->>'firmante_nombre', '')), '');
  v_documento text := nullif(upper(regexp_replace(coalesce(p->>'firmante_documento', ''), '\s', '', 'g')), '');
  v_calidad text := nullif(btrim(coalesce(p->>'firmante_calidad', '')), '');
  v_conforme boolean;
  v_observacion text := nullif(btrim(coalesce(p->>'observacion_cliente', '')), '');
begin
  if v_combustible is not null and v_combustible not in ('vacío', '1/4', '1/2', '3/4', 'lleno') then
    raise exception 'Nivel de combustible inválido' using errcode = '22023';
  end if;
  if v_nombre is not null and length(v_nombre) not between 2 and 120 then
    raise exception 'Nombre de quien firma inválido' using errcode = '22023';
  end if;
  if v_documento is not null and v_documento !~ '^[0-9A-Z-]{6,15}$' then
    raise exception 'Documento de quien firma inválido' using errcode = '22023';
  end if;
  if v_calidad is not null and v_calidad not in ('propietario', 'encargado', 'conductor', 'representante') then
    raise exception 'Calidad de quien firma inválida' using errcode = '22023';
  end if;
  if (v_nombre is null) <> (v_calidad is null) or (v_documento is not null and v_nombre is null) then
    raise exception 'Indica el nombre y la calidad de quien firma por el cliente' using errcode = '22023';
  end if;
  if p_tipo = 'salida' then
    v_conforme := case p->>'conforme' when 'true' then true when 'false' then false end;
    if p->>'conforme' is not null and v_conforme is null then
      raise exception 'Indica si el cliente recibe conforme' using errcode = '22023';
    end if;
    if v_conforme is false and v_observacion is null then
      raise exception 'Escribe la observación del cliente' using errcode = '22023';
    end if;
    if length(v_observacion) > 500 then
      raise exception 'La observación del cliente es demasiado larga' using errcode = '22023';
    end if;
  else
    v_observacion := null;
  end if;
  return jsonb_build_object('combustible', v_combustible, 'revision', privado.revision_acta(p->'revision'),
    'firmante_nombre', v_nombre, 'firmante_documento', v_documento, 'firmante_calidad', v_calidad,
    'conforme', v_conforme, 'observacion_cliente', v_observacion);
end $$;

revoke all on function privado.revision_acta(jsonb), privado.datos_acta(jsonb, text)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------- Ingreso
create or replace function public.ingresar_visita(p jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare vehiculo public.vehiculos; visita public.visitas; km integer; observaciones text; v_acta jsonb;
begin
 if coalesce(privado.rol_sistema(),'') not in ('admin','vendedor') then raise exception 'Operación no autorizada'; end if;
 v_acta:=privado.datos_acta(p,'ingreso');
 select * into strict vehiculo from public.vehiculos where id=(p->>'vehiculo_id')::uuid for update;
 km:=(p->>'kilometraje')::int;
 observaciones:=left(coalesce(p->>'observaciones',''),2000);
 if km<vehiculo.kilometraje then raise exception 'Kilometraje inferior al registrado'; end if;
 insert into public.visitas(vehiculo_id,cliente_id,kilometraje,combustible,observaciones)
 values(vehiculo.id,vehiculo.cliente_id,km,v_acta->>'combustible',observaciones) returning * into visita;
 insert into public.actas(visita_id,vehiculo_id,cliente_id,tipo,kilometraje,combustible,observaciones,
   revision,firmante_nombre,firmante_documento,firmante_calidad,registrada_por)
 values(visita.id,vehiculo.id,vehiculo.cliente_id,'ingreso',km,visita.combustible,observaciones,
   v_acta->'revision',v_acta->>'firmante_nombre',v_acta->>'firmante_documento',v_acta->>'firmante_calidad',auth.uid());
 update public.vehiculos set kilometraje=km where id=vehiculo.id;
 return visita.id;
end $$;

-- ---------------------------------------------------------------- Salida (entrega)
create or replace function public.avanzar_visita(p jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare visita public.visitas; rol text; siguiente text; km integer; asignado uuid; garantia integer; v_acta jsonb;
begin
 rol:=coalesce(privado.rol_sistema(),'');
 if rol not in ('admin','vendedor','mecanico') then raise exception 'Operación no autorizada'; end if;
 select * into strict visita from public.visitas where id=(p->>'id')::uuid for update;
 siguiente:=p->>'estado';
 if rol='mecanico' and (visita.operador_id is distinct from auth.uid() or siguiente is distinct from 'listo') then raise exception 'Operación no autorizada'; end if;
 if siguiente='cotizado' and visita.estado='ingresado' and rol in ('admin','vendedor') then
  if not (length(trim(p->>'descripcion')) between 2 and 1000) then raise exception 'Descripción inválida'; end if;
  insert into public.cotizaciones(visita_id,vehiculo_id,cliente_id,descripcion,subtotal)
  values(visita.id,visita.vehiculo_id,visita.cliente_id,trim(p->>'descripcion'),(p->>'subtotal')::numeric);
 elsif siguiente='aprobado' and visita.estado='cotizado' and rol in ('admin','vendedor') then
  null;
 elsif siguiente='en_proceso' and visita.estado='aprobado' and rol in ('admin','vendedor') then
  if coalesce(length(trim(p->>'instrucciones')),0) not between 2 and 1000 then raise exception 'Instrucciones inválidas'; end if;
  asignado:=(p->>'operador_id')::uuid;
  garantia:=coalesce((p->>'garantia_dias')::int,0);
  if not exists(select 1 from public.perfiles p_mech where p_mech.id=asignado and p_mech.activo and p_mech.rol='mecanico') then raise exception 'Operador inválido'; end if;
  insert into public.ordenes_trabajo(visita_id,vehiculo_id,cliente_id,operador_id,descripcion,placa,garantia_dias)
  select visita.id,visita.vehiculo_id,visita.cliente_id,asignado,trim(p->>'instrucciones'),v.placa,garantia
  from public.cotizaciones c join public.vehiculos v on v.id=visita.vehiculo_id where c.visita_id=visita.id;
  update public.visitas set operador_id=asignado where id=visita.id;
 elsif siguiente='listo' and visita.estado='en_proceso' then
  update public.ordenes_trabajo set finalizada=now() where visita_id=visita.id;
 elsif siguiente='entregado' and visita.estado='listo' and rol in ('admin','vendedor') then
  km:=(p->>'kilometraje')::int;
  if km is null or km<visita.kilometraje then raise exception 'Kilometraje inválido'; end if;
  v_acta:=privado.datos_acta(p,'salida');
  insert into public.actas(visita_id,vehiculo_id,cliente_id,tipo,kilometraje,combustible,observaciones,
    revision,firmante_nombre,firmante_documento,firmante_calidad,conforme,observacion_cliente,registrada_por)
  values(visita.id,visita.vehiculo_id,visita.cliente_id,'salida',km,v_acta->>'combustible',left(coalesce(p->>'observaciones',''),2000),
    v_acta->'revision',v_acta->>'firmante_nombre',v_acta->>'firmante_documento',v_acta->>'firmante_calidad',
    (v_acta->>'conforme')::boolean,v_acta->>'observacion_cliente',auth.uid());
  update public.vehiculos set kilometraje=km where id=visita.vehiculo_id;
  update public.ordenes_trabajo set garantia_hasta=(now() at time zone 'America/Lima')::date+garantia_dias
  where visita_id=visita.id and garantia_dias>0;
  update public.visitas set salida=now() where id=visita.id;
 else raise exception 'Transición inválida'; end if;
 update public.visitas set estado=siguiente where id=visita.id;
end $$;

-- ---------------------------------------------------------------- Retiro sin trabajo
-- La versión con «p_salida» registra la revisión y la conformidad del retiro; la de tres
-- argumentos se conserva para los clientes anteriores.
create function public.retirar_sin_trabajo(p_visita uuid, p_motivo text, p_kilometraje integer, p_salida jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_visita public.visitas;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_acta jsonb;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo del retiro' using errcode = '22023';
  end if;
  v_acta := privado.datos_acta(coalesce(p_salida, '{}'::jsonb), 'salida');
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
  insert into public.actas (visita_id, vehiculo_id, cliente_id, tipo, kilometraje, combustible, observaciones,
    revision, firmante_nombre, firmante_documento, firmante_calidad, conforme, observacion_cliente, registrada_por)
  values (v_visita.id, v_visita.vehiculo_id, v_visita.cliente_id, 'salida', p_kilometraje, v_acta->>'combustible',
    'Retiro sin trabajo: ' || v_motivo, v_acta->'revision', v_acta->>'firmante_nombre',
    v_acta->>'firmante_documento', v_acta->>'firmante_calidad', (v_acta->>'conforme')::boolean,
    v_acta->>'observacion_cliente', auth.uid());
  update public.vehiculos set kilometraje = p_kilometraje where id = v_visita.vehiculo_id;
  update public.visitas set estado = 'entregado', salida = now() where id = p_visita;
end $$;

create or replace function public.retirar_sin_trabajo(p_visita uuid, p_motivo text, p_kilometraje integer)
returns void language sql security definer set search_path = '' as $$
  select public.retirar_sin_trabajo(p_visita, p_motivo, p_kilometraje, '{}'::jsonb);
$$;

-- ---------------------------------------------------------------- Completar actas anteriores
-- Un acta sin revisión (registrada antes de este cambio) se completa una sola vez.
create function public.completar_acta(p_visita uuid, p_tipo text, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_acta public.actas;
  v_datos jsonb;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_tipo is null or p_tipo not in ('ingreso', 'salida') then
    raise exception 'Tipo de acta inválido' using errcode = '22023';
  end if;
  select * into v_acta from public.actas where visita_id = p_visita and tipo = p_tipo for update;
  if not found then
    raise exception 'Acta no encontrada' using errcode = '22023';
  end if;
  if v_acta.revision <> '{}'::jsonb then
    raise exception 'El acta ya tiene su revisión registrada' using errcode = '22023';
  end if;
  v_datos := privado.datos_acta(coalesce(p, '{}'::jsonb), p_tipo);
  if v_datos->'revision' = '{}'::jsonb then
    raise exception 'Revisa todos los puntos del vehículo' using errcode = '22023';
  end if;
  update public.actas set
    revision = v_datos->'revision',
    combustible = coalesce(combustible, v_datos->>'combustible'),
    firmante_nombre = v_datos->>'firmante_nombre',
    firmante_documento = v_datos->>'firmante_documento',
    firmante_calidad = v_datos->>'firmante_calidad',
    conforme = (v_datos->>'conforme')::boolean,
    observacion_cliente = v_datos->>'observacion_cliente',
    registrada_por = coalesce(registrada_por, auth.uid())
  where id = v_acta.id;
end $$;

-- ---------------------------------------------------------------- Impresión
create function public.acta_visita_erp(p_visita uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_visita public.visitas;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_visita from public.visitas where id = p_visita;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'visita', jsonb_build_object('id', v_visita.id, 'ingreso', v_visita.ingreso, 'salida', v_visita.salida,
      'estado', v_visita.estado),
    'empresa', (
      select jsonb_build_object('nombre', e.nombre, 'nombre_comercial', e.nombre_comercial, 'ruc', e.ruc,
        'direccion', concat_ws(', ', nullif(e.direccion, ''), nullif(e.ciudad, '')), 'telefono', e.telefono)
      from public.empresa e where e.legacy_id = 'config-empresa'
    ),
    'cliente', (
      select jsonb_build_object('nombre', c.nombre, 'documento', c.documento, 'telefono', c.telefono)
      from public.clientes c where c.id = v_visita.cliente_id
    ),
    'vehiculo', (
      select jsonb_build_object('placa', v.placa, 'marca', v.marca, 'modelo', v.modelo, 'anio', v.anio,
        'color', v.color, 'vin', v.vin)
      from public.vehiculos v where v.id = v_visita.vehiculo_id
    ),
    'actas', coalesce((
      select jsonb_agg(jsonb_build_object('tipo', a.tipo, 'registrada', a.registrada, 'kilometraje', a.kilometraje,
          'combustible', a.combustible, 'observaciones', a.observaciones, 'revision', a.revision,
          'firmante_nombre', a.firmante_nombre, 'firmante_documento', a.firmante_documento,
          'firmante_calidad', a.firmante_calidad, 'conforme', a.conforme,
          'observacion_cliente', a.observacion_cliente,
          'registrada_por', (select p.nombre from public.perfiles p where p.id = a.registrada_por))
        order by a.tipo)
      from public.actas a where a.visita_id = p_visita
    ), '[]'::jsonb),
    'cotizacion', (
      select jsonb_build_object('descripcion', q.descripcion, 'rechazada', q.rechazada is not null,
        'motivo_rechazo', q.motivo_rechazo)
      from public.cotizaciones q where q.visita_id = p_visita
    ),
    'orden', (
      select jsonb_build_object('descripcion', o.descripcion, 'garantia_dias', o.garantia_dias,
        'garantia_hasta', o.garantia_hasta,
        'mecanico', (select p.nombre from public.perfiles p where p.id = o.operador_id))
      from public.ordenes_trabajo o where o.visita_id = p_visita
    ),
    'trabajos', coalesce((
      select jsonb_agg(jsonb_build_object('tipo', i.tipo, 'descripcion', i.descripcion, 'cantidad', i.cantidad)
        order by i.orden)
      from public.ventas_taller_items i join public.ventas_taller v on v.id = i.venta_id
      where v.visita_id = p_visita and v.anulada is null
    ), '[]'::jsonb)
  );
end $$;

-- ---------------------------------------------------------------- Permisos
revoke all on function public.retirar_sin_trabajo(uuid, text, integer, jsonb),
  public.completar_acta(uuid, text, jsonb), public.acta_visita_erp(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.retirar_sin_trabajo(uuid, text, integer, jsonb),
  public.completar_acta(uuid, text, jsonb), public.acta_visita_erp(uuid)
  to authenticated;

-- ---------------------------------------------------------------------
-- 20261203002300_entrega_con_saldo.sql
-- ---------------------------------------------------------------------

-- Un vehículo con trabajo cobrable solo se entrega si su venta está pagada,
-- o si el administrador autoriza la entrega con saldo pendiente (con motivo).
-- La regla vive en un trigger del acta de salida, así cubre cualquier camino de entrega.

create table public.autorizaciones_entrega (
  id uuid primary key default gen_random_uuid(),
  visita_id uuid not null unique references public.visitas(id),
  saldo numeric(12,2) not null check (saldo >= 0),
  motivo text not null check (length(btrim(motivo)) between 5 and 240),
  autorizada timestamptz not null default now(),
  autorizada_por uuid not null references public.perfiles(id)
);
alter table public.autorizaciones_entrega enable row level security;
revoke all on public.autorizaciones_entrega from public, anon, authenticated, service_role;
grant select on public.autorizaciones_entrega to authenticated;
create policy leer_autorizaciones_entrega on public.autorizaciones_entrega for select to authenticated
  using ((select privado.rol_sistema()) in ('admin', 'vendedor', 'caja'));
create trigger auditoria_autorizaciones_entrega after insert or update or delete on public.autorizaciones_entrega
  for each row execute function privado.registrar_auditoria();

-- Qué falta para entregar: venta registrada y saldo cero, salvo autorización.
create function privado.estado_entrega(p_visita uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_cotizacion public.cotizaciones;
  v_venta uuid;
  v_total numeric := 0;
  v_cobrado numeric := 0;
  v_autorizacion jsonb;
  v_requiere boolean;
begin
  select * into v_cotizacion from public.cotizaciones where visita_id = p_visita;
  -- Sin cotización, cotización rechazada o trabajo sin costo: no hay nada que cobrar.
  v_requiere := found and v_cotizacion.rechazada is null and v_cotizacion.subtotal > 0;
  select v.id, v.total, coalesce((select sum(c.importe) from public.ventas_taller_cobros c where c.venta_id = v.id), 0)
    into v_venta, v_total, v_cobrado
  from public.ventas_taller v
  where v.visita_id = p_visita and v.anulada is null;
  select jsonb_build_object('motivo', a.motivo, 'saldo', a.saldo, 'autorizada', a.autorizada,
      'autorizada_por', coalesce(p.nombre, ''))
    into v_autorizacion
  from public.autorizaciones_entrega a left join public.perfiles p on p.id = a.autorizada_por
  where a.visita_id = p_visita;
  return jsonb_build_object(
    'requiere_cobro', v_requiere,
    'venta_id', v_venta,
    'total', coalesce(v_total, 0),
    'cobrado', coalesce(v_cobrado, 0),
    'saldo', greatest(coalesce(v_total, 0) - coalesce(v_cobrado, 0), 0),
    'autorizacion', v_autorizacion,
    'habilitada', not v_requiere or v_autorizacion is not null
      or (v_venta is not null and coalesce(v_total, 0) - coalesce(v_cobrado, 0) <= 0)
  );
end $$;
revoke all on function privado.estado_entrega(uuid) from public, anon, authenticated, service_role;

create function privado.verificar_entrega() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_estado jsonb;
begin
  if new.tipo <> 'salida' then
    return new;
  end if;
  v_estado := privado.estado_entrega(new.visita_id);
  if (v_estado->>'habilitada')::boolean then
    return new;
  end if;
  if v_estado->>'venta_id' is null then
    raise exception 'Registra la venta del servicio antes de entregar el vehículo, o pide la autorización del administrador'
      using errcode = '22023';
  end if;
  raise exception 'Falta cobrar S/ % de la venta. Registra el cobro o pide la autorización del administrador',
    to_char((v_estado->>'saldo')::numeric, 'FM999999990.00')
    using errcode = '22023';
end $$;
revoke all on function privado.verificar_entrega() from public, anon, authenticated, service_role;
create trigger actas_verificar_entrega before insert on public.actas
  for each row execute function privado.verificar_entrega();

create function public.estado_entrega_erp(p_visita uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return privado.estado_entrega(p_visita);
end $$;

create function public.autorizar_entrega(p_visita uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_estado public.visitas.estado%type;
  v_entrega jsonb;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Solo el administrador autoriza entregas con saldo pendiente' using errcode = '42501';
  end if;
  if length(v_motivo) not between 5 and 240 then
    raise exception 'Escribe el motivo de la autorización (5 a 240 caracteres)' using errcode = '22023';
  end if;
  select estado into v_estado from public.visitas where id = p_visita for update;
  if not found then
    raise exception 'Visita no encontrada' using errcode = '22023';
  end if;
  if v_estado <> 'listo' then
    raise exception 'Solo se autoriza la entrega de un vehículo listo' using errcode = '22023';
  end if;
  v_entrega := privado.estado_entrega(p_visita);
  if (v_entrega->>'habilitada')::boolean then
    raise exception 'La entrega no necesita autorización' using errcode = '22023';
  end if;
  insert into public.autorizaciones_entrega (visita_id, saldo, motivo, autorizada_por)
  values (p_visita,
    case when v_entrega->>'venta_id' is null then 0 else (v_entrega->>'saldo')::numeric end,
    v_motivo, auth.uid());
end $$;

revoke all on function public.estado_entrega_erp(uuid) from public, anon, service_role;
revoke all on function public.autorizar_entrega(uuid, text) from public, anon, service_role;
grant execute on function public.estado_entrega_erp(uuid) to authenticated;
grant execute on function public.autorizar_entrega(uuid, text) to authenticated;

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
      ('20261203002200','actas_revision'),
      ('20261203002300','entrega_con_saldo');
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
