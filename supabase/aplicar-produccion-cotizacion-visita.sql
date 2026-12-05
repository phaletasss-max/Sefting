-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261206000400_cotizacion_visita.sql … 20261206000400_cotizacion_visita.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.previsualizar_cotizacion_erp(jsonb)') is not null) then
    raise exception 'Falta una migración anterior (20261206000300_cotizaciones_pantalla). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('privado.bloquear_visita_cotizacion(uuid)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261206000400_cotizacion_visita.sql
-- ---------------------------------------------------------------------

-- PT-03.4: la aprobación comercial por líneas queda vinculada a la visita.
alter table public.cotizaciones_erp
  add constraint cotizaciones_erp_id_visita_key unique (id, visita_id);

alter table public.visitas
  add column cotizacion_aprobada_id uuid,
  add constraint visitas_cotizacion_aprobada_fkey
    foreign key (cotizacion_aprobada_id, id) references public.cotizaciones_erp(id, visita_id),
  add constraint visitas_estado_cotizacion_aprobada_check
    check (cotizacion_aprobada_id is null or estado in ('aprobado', 'en_proceso', 'listo', 'entregado'));

-- Vincula aprobaciones históricas inequívocas de visitas abiertas.
with aprobaciones as (
  select visita_id, (array_agg(id))[1] as id
  from public.cotizaciones_erp
  where origen = 'taller' and not presupuesto_global and estado = 'aprobada' and reemplazada_por is null
  group by visita_id having count(*) = 1
)
update public.visitas v
set estado = 'aprobado', cotizacion_aprobada_id = a.id
from aprobaciones a
where v.id = a.visita_id and v.salida is null and v.estado in ('ingresado', 'cotizado')
  and not exists (select 1 from public.cotizaciones_erp c where c.visita_id = v.id and c.presupuesto_global)
  and not exists (select 1 from public.ventas_taller vt where vt.visita_id = v.id and vt.anulada is null);

create function privado.bloquear_visita_cotizacion(p_cotizacion uuid) returns public.visitas
language plpgsql set search_path = '' as $$
declare
  v_visita public.visitas;
begin
  select v.* into v_visita from public.visitas v
  where v.id = (select q.visita_id from public.cotizaciones_erp q where q.id = p_cotizacion)
  for no key update;
  return v_visita;
end $$;

create function privado.validar_cotizacion_en_visita(p_visita public.visitas) returns void
language plpgsql set search_path = '' as $$
begin
  if p_visita.id is null then return; end if;
  if exists (select 1 from public.cotizaciones_erp q where q.visita_id = p_visita.id and q.presupuesto_global) then
    raise exception 'La visita ya tiene un presupuesto global. Gestiona ese presupuesto desde la visita' using errcode = '22023';
  end if;
  if p_visita.cotizacion_aprobada_id is not null then
    raise exception 'La visita ya tiene una cotización aprobada' using errcode = '22023';
  end if;
  if p_visita.salida is not null or p_visita.estado not in ('ingresado', 'cotizado') then
    raise exception 'La visita debe estar abierta, ingresada o cotizada' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.cotizaciones_erp q
    where q.visita_id = p_visita.id and not q.presupuesto_global and q.estado in ('aprobada', 'convertida')
  ) then
    raise exception 'La visita tiene aprobaciones anteriores sin resolver. Revisa las cotizaciones de la visita' using errcode = '22023';
  end if;
end $$;

create or replace function public.enviar_cotizacion(p_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_visita public.visitas;
  v_cotizacion public.cotizaciones_erp;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  v_visita := privado.bloquear_visita_cotizacion(p_id);
  v_cotizacion := privado.bloquear_cotizacion_comercial(p_id);
  if v_cotizacion.estado = 'enviada' and v_cotizacion.enviada_por = auth.uid() then
    if v_visita.estado = 'ingresado' and v_visita.salida is null
      and not exists (select 1 from public.cotizaciones_erp q where q.visita_id = v_visita.id and q.presupuesto_global) then
      update public.visitas set estado = 'cotizado' where id = v_visita.id;
    end if;
    return p_id;
  end if;
  if v_cotizacion.estado <> 'borrador' then
    raise exception 'Solo puedes enviar un borrador' using errcode = '22023';
  end if;
  if v_cotizacion.vence < (clock_timestamp() at time zone 'America/Lima')::date then
    raise exception 'La vigencia del borrador terminó. Actualízala antes de enviar' using errcode = '22023';
  end if;
  perform privado.validar_cotizacion_en_visita(v_visita);
  update public.cotizaciones_erp set estado = 'enviada', enviada_en = clock_timestamp(),
    enviada_por = auth.uid(), revision = revision + 1 where id = p_id;
  if v_visita.estado = 'ingresado' then
    update public.visitas set estado = 'cotizado' where id = v_visita.id;
  end if;
  return p_id;
end $$;

create or replace function public.aprobar_cotizacion(p_id uuid, p_nombre text, p_medio text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_visita public.visitas;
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
  v_visita := privado.bloquear_visita_cotizacion(p_id);
  v_cotizacion := privado.bloquear_cotizacion_comercial(p_id);
  if v_cotizacion.estado = 'aprobada' and v_cotizacion.aprobada_por = auth.uid()
    and v_cotizacion.aprobada_nombre = v_nombre and v_cotizacion.aprobada_medio = p_medio then
    return p_id;
  end if;
  perform privado.validar_respuesta_cotizacion(v_cotizacion);
  perform privado.validar_cotizacion_en_visita(v_visita);
  update public.cotizaciones_erp set estado = 'aprobada', aprobada_en = clock_timestamp(), aprobada_por = auth.uid(),
    aprobada_nombre = v_nombre, aprobada_medio = p_medio, revision = revision + 1 where id = p_id;
  if v_visita.id is not null then
    update public.visitas set estado = 'aprobado', cotizacion_aprobada_id = p_id where id = v_visita.id;
  end if;
  return p_id;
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
    if not found then raise exception 'No se pudo generar la orden para el vehículo de la visita' using errcode = '22023'; end if;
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

create or replace function privado.estado_entrega(p_visita uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_aprobada uuid;
  v_total_aprobada numeric;
  v_venta uuid;
  v_total numeric;
  v_cobrado numeric;
  v_autorizacion jsonb;
  v_requiere boolean;
begin
  select q.id, q.total into v_aprobada, v_total_aprobada
  from public.visitas vi join public.cotizaciones_erp q on q.id = vi.cotizacion_aprobada_id
  where vi.id = p_visita;
  v_requiere := coalesce(v_total_aprobada > 0, exists (
    select 1 from public.cotizaciones q where q.visita_id = p_visita and q.rechazada is null and q.subtotal > 0
  ));
  select v.id, v.total, coalesce((select sum(c.importe) from public.ventas_taller_cobros c where c.venta_id = v.id), 0)
    into v_venta, v_total, v_cobrado
  from public.ventas_taller v
  where v.visita_id = p_visita and v.anulada is null and (v_aprobada is null or v.cotizacion_id = v_aprobada);
  v_total := coalesce(v_total, v_total_aprobada, 0);
  v_cobrado := coalesce(v_cobrado, 0);
  select jsonb_build_object('motivo', a.motivo, 'saldo', a.saldo, 'autorizada', a.autorizada,
      'autorizada_por', coalesce(p.nombre, ''))
    into v_autorizacion
  from public.autorizaciones_entrega a left join public.perfiles p on p.id = a.autorizada_por
  where a.visita_id = p_visita;
  return jsonb_build_object(
    'requiere_cobro', v_requiere,
    'venta_id', v_venta,
    'total', v_total,
    'cobrado', v_cobrado,
    'saldo', greatest(v_total - v_cobrado, 0),
    'autorizacion', v_autorizacion,
    'habilitada', not v_requiere or v_autorizacion is not null
      or (v_venta is not null and v_total - v_cobrado <= 0)
  );
end $$;

create or replace function public.retirar_sin_trabajo(p_visita uuid, p_motivo text, p_kilometraje integer, p_salida jsonb)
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
  select * into v_visita from public.visitas where id = p_visita for no key update;
  if not found then raise exception 'Visita no encontrada' using errcode = '22023'; end if;
  if v_visita.estado not in ('ingresado', 'cotizado', 'aprobado') then
    raise exception 'El vehículo ya tiene trabajo en curso' using errcode = '22023';
  end if;
  if p_kilometraje is null or p_kilometraje < v_visita.kilometraje then
    raise exception 'Kilometraje inválido' using errcode = '22023';
  end if;
  if exists (select 1 from public.ventas_taller where visita_id = p_visita and anulada is null) then
    raise exception 'La visita tiene una venta vigente' using errcode = '22023';
  end if;
  update public.cotizaciones_erp set estado = 'rechazada', rechazada = now(), motivo_rechazo = v_motivo
  where visita_id = p_visita and presupuesto_global and rechazada is null;
  update public.cotizaciones_erp set estado = 'rechazada', rechazada = now(), motivo_rechazo = v_motivo,
    rechazada_por = auth.uid(), revision = revision + 1
  where visita_id = p_visita and not presupuesto_global and estado = 'enviada' and reemplazada_por is null
    and vence >= (now() at time zone 'America/Lima')::date;
  if v_visita.cotizacion_aprobada_id is not null then
    update public.visitas set cotizacion_aprobada_id = null where id = p_visita;
  end if;
  insert into public.actas (visita_id, vehiculo_id, cliente_id, tipo, kilometraje, combustible, observaciones,
    revision, firmante_nombre, firmante_documento, firmante_calidad, conforme, observacion_cliente, registrada_por)
  values (v_visita.id, v_visita.vehiculo_id, v_visita.cliente_id, 'salida', p_kilometraje, v_acta->>'combustible',
    'Retiro sin trabajo: ' || v_motivo, v_acta->'revision', v_acta->>'firmante_nombre',
    v_acta->>'firmante_documento', v_acta->>'firmante_calidad', (v_acta->>'conforme')::boolean,
    v_acta->>'observacion_cliente', auth.uid());
  update public.vehiculos set kilometraje = p_kilometraje where id = v_visita.vehiculo_id;
  update public.visitas set estado = 'entregado', salida = now() where id = p_visita;
end $$;

create or replace function public.autorizar_entrega(p_visita uuid, p_motivo text) returns void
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
  select estado into v_estado from public.visitas where id = p_visita for no key update;
  if not found then raise exception 'Visita no encontrada' using errcode = '22023'; end if;
  if v_estado <> 'listo' then
    raise exception 'Solo se autoriza la entrega de un vehículo listo' using errcode = '22023';
  end if;
  v_entrega := privado.estado_entrega(p_visita);
  if (v_entrega->>'habilitada')::boolean then
    raise exception 'La entrega no necesita autorización' using errcode = '22023';
  end if;
  insert into public.autorizaciones_entrega (visita_id, saldo, motivo, autorizada_por)
  values (p_visita, (v_entrega->>'saldo')::numeric, v_motivo, auth.uid());
end $$;

revoke all on function privado.bloquear_visita_cotizacion(uuid),
  privado.validar_cotizacion_en_visita(public.visitas), privado.estado_entrega(uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.enviar_cotizacion(uuid), public.aprobar_cotizacion(uuid, text, text),
  public.avanzar_visita(jsonb), public.retirar_sin_trabajo(uuid, text, integer, jsonb), public.autorizar_entrega(uuid, text)
  from public, anon, service_role;
grant execute on function public.enviar_cotizacion(uuid), public.aprobar_cotizacion(uuid, text, text),
  public.avanzar_visita(jsonb), public.retirar_sin_trabajo(uuid, text, integer, jsonb), public.autorizar_entrega(uuid, text)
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
      ('20261206000400','cotizacion_visita');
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
