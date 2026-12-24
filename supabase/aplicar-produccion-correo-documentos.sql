-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261224100000_correo_documentos.sql … 20261224100000_correo_documentos.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regclass('public.reportes_enviados_erp') is not null) then
    raise exception 'Falta una migración anterior (20261223130000_reportes_programados). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.correos_enviados_erp(date, date)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261224100000_correo_documentos.sql
-- ---------------------------------------------------------------------

-- PT-34.2 y 34.3: estado de cuenta, actas y orden de compra por correo, y bandeja de todo lo
-- enviado. Mismo patrón que el correo de comprobantes: se reserva antes de enviar y un resultado
-- incierto nunca se repite solo. Ahora queda guardado el destinatario y el administrador anota,
-- después de mirar la carpeta Enviados, si un envío incierto salió o no. Lo que no salió se
-- puede volver a enviar.

alter table public.proveedores_erp add column correo text
  check (length(correo) <= 120 and correo ~ '^[^@[:space:],;<>"]+@[^@[:space:],;<>"]+\.[a-z]{2,}$');

create function public.definir_correo_proveedor_erp(p_id uuid, p_correo text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.exigir_permiso('proveedor.gestionar');
  begin
    update public.proveedores_erp set correo = lower(nullif(btrim(coalesce(p_correo, '')), '')) where id = p_id;
  exception when check_violation then
    raise exception 'Escribe un correo válido' using errcode = '22023';
  end;
  if not found then raise exception 'Proveedor no encontrado' using errcode = '22023'; end if;
end $$;

create table privado.correos_documento_erp (
  id uuid primary key,
  clase text not null check (clase in ('estado_cuenta','acta_ingreso','acta_salida','orden_compra')),
  -- Cliente, visita u orden de compra, según la clase.
  referencia_id uuid not null,
  destinatario text not null check (length(destinatario) <= 120),
  operador_id uuid not null references public.perfiles(id),
  sha256_pdf text not null check (sha256_pdf ~ '^[0-9a-f]{64}$'),
  registrada timestamptz not null default clock_timestamp(),
  resuelta timestamptz,
  estado text not null default 'reservado' check (estado in ('reservado','aceptado','incierto')),
  proveedor_id uuid,
  check ((estado = 'aceptado') = (proveedor_id is not null)),
  check ((estado = 'reservado') = (resuelta is null))
);
create unique index correos_documento_en_curso on privado.correos_documento_erp (clase, referencia_id)
  where estado = 'reservado';
create index correos_documento_historial on privado.correos_documento_erp (clase, referencia_id, registrada desc);

-- Lo que una persona comprobó en la carpeta Enviados. El id es el del envío.
create table privado.revisiones_correo_erp (
  id uuid primary key,
  salio boolean not null,
  revisado_por uuid not null references public.perfiles(id),
  registrada timestamptz not null default clock_timestamp()
);
create trigger auditoria_revisiones_correo_erp after insert or update or delete on privado.revisiones_correo_erp
  for each row execute function privado.registrar_auditoria();

alter table privado.correos_documento_erp enable row level security;
alter table privado.revisiones_correo_erp enable row level security;
revoke all on privado.correos_documento_erp, privado.revisiones_correo_erp
  from public, anon, authenticated, service_role;

-- Los envíos anteriores quedan sin destinatario: no se guardaba y no se inventa.
alter table privado.correos_comprobante_erp add column destinatario text;
alter table privado.correos_cotizacion_erp add column destinatario text;
-- Una cotización admite otro intento solo si se comprobó que el anterior no salió.
alter table privado.correos_cotizacion_erp drop constraint correos_cotizacion_erp_cotizacion_id_key;
create index correos_cotizacion_por_cotizacion on privado.correos_cotizacion_erp (cotizacion_id);

-- Todos los envíos con su estado real. Una reserva de más de 10 minutos quedó a medias: es incierta.
create view privado.envios_correo_erp as
select e.id, e.clase, e.referencia_id, e.destinatario, e.operador_id, e.registrada, e.resuelta,
  case
    when r.salio then 'confirmado'
    when not r.salio then 'no_enviado'
    when e.estado = 'reservado' and e.registrada < clock_timestamp() - interval '10 minutes' then 'incierto'
    else e.estado
  end as estado
from (
  select id, 'cotizacion' as clase, cotizacion_id as referencia_id, destinatario, operador_id, registrada, resuelta, estado
  from privado.correos_cotizacion_erp
  union all
  select id, 'comprobante', venta_id, destinatario, operador_id, registrada, resuelta, estado
  from privado.correos_comprobante_erp
  union all
  select id, clase, referencia_id, destinatario, operador_id, registrada, resuelta, estado
  from privado.correos_documento_erp
  union all
  select s.id, 'reporte', s.programa_id, p.destinatario, null, s.registrado, s.resuelto,
    case s.estado when 'enviado' then 'aceptado' when 'fallido' then 'no_enviado' else s.estado end
  from public.reportes_enviados_erp s
  join public.reportes_programados_erp p on p.id = s.programa_id
  where s.estado <> 'omitido'
) e
left join privado.revisiones_correo_erp r on r.id = e.id;
revoke all on privado.envios_correo_erp from public, anon, authenticated, service_role;

create function privado.puede_enviar_documento(p_clase text, p_rol text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(case p_clase
    when 'orden_compra' then p_rol = 'admin'
    when 'estado_cuenta' then p_rol in ('admin','vendedor','caja')
    when 'acta_ingreso' then p_rol in ('admin','vendedor','caja')
    when 'acta_salida' then p_rol in ('admin','vendedor','caja')
  end, false)
$$;

-- Correo registrado del cliente o del proveedor del documento.
create function privado.correo_de_documento(p_clase text, p_referencia uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case p_clase
    when 'orden_compra' then (select p.correo from public.compras_erp c
      join public.proveedores_erp p on p.id = c.proveedor_id where c.id = p_referencia)
    when 'estado_cuenta' then (select c.correo from public.clientes c where c.id = p_referencia)
    else (select c.correo from public.visitas v
      join public.clientes c on c.id = v.cliente_id where v.id = p_referencia)
  end
$$;

-- Por qué no se puede enviar el documento; nulo si está listo.
create function privado.impedimento_documento(p_clase text, p_referencia uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case p_clase
    when 'orden_compra' then (select case
        when c.anulada is not null then 'La orden está anulada'
        when c.aprobacion <> 'aprobada' then 'Primero se aprueba la orden' end
      from (select 1) x left join public.compras_erp c on c.id = p_referencia)
    when 'estado_cuenta' then (select case
        when c.fusionado_en is not null then 'La ficha se unió con otra: envíalo desde la que quedó' end
      from (select 1) x left join public.clientes c on c.id = p_referencia)
    when 'acta_ingreso' then case when not exists (select 1 from public.actas a
        where a.visita_id = p_referencia and a.tipo = 'ingreso' and a.revision <> '{}'::jsonb)
      then 'El acta de ingreso todavía no se emite' end
    when 'acta_salida' then case when not exists (select 1 from public.actas a
        where a.visita_id = p_referencia and a.tipo = 'salida')
      then 'El acta de salida todavía no existe' end
    else 'Documento no admitido'
  end
$$;

create function public.estado_correo_documento_erp(p_clase text, p_referencia uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not privado.puede_enviar_documento(p_clase, privado.rol_sistema()) then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'correo', privado.correo_de_documento(p_clase, p_referencia),
    'impedimento', privado.impedimento_documento(p_clase, p_referencia),
    'envios', coalesce((select jsonb_agg(jsonb_build_object('estado', e.estado, 'registrada', e.registrada,
        'destinatario', e.destinatario) order by e.registrada desc)
      from (select * from privado.envios_correo_erp x where x.clase = p_clase and x.referencia_id = p_referencia
        order by x.registrada desc limit 5) e), '[]'::jsonb));
end $$;

create function public.reservar_correo_documento_servicio(
  p_id uuid, p_clase text, p_referencia uuid, p_actor uuid, p_correo text, p_sha256 text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_impedimento text;
begin
  if not exists (select 1 from public.perfiles p where p.id = p_actor and p.activo and not p.debe_cambiar_password
      and privado.puede_enviar_documento(p_clase, p.rol)) then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or p_referencia is null or p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'Solicitud inválida' using errcode = '22023';
  end if;
  -- Un documento a la vez: dos personas no lo envían al mismo tiempo.
  perform pg_advisory_xact_lock(hashtextextended(p_clase || p_referencia::text, 20261224));
  v_impedimento := privado.impedimento_documento(p_clase, p_referencia);
  if v_impedimento is not null then
    raise exception '%', v_impedimento using errcode = '22023';
  end if;
  if p_correo is null or privado.correo_de_documento(p_clase, p_referencia) is distinct from p_correo then
    raise exception 'Cambió el destinatario; verifica su correo' using errcode = '22023';
  end if;
  if exists (select 1 from privado.correos_documento_erp
      where clase = p_clase and referencia_id = p_referencia and estado = 'reservado') then
    raise exception 'Hay un envío en curso; revisa su estado' using errcode = '22023';
  end if;
  if (select count(*) from privado.envios_correo_erp e
      where e.clase = p_clase and e.referencia_id = p_referencia and e.estado <> 'no_enviado'
        and (e.registrada at time zone 'America/Lima')::date = (now() at time zone 'America/Lima')::date) >= 3 then
    raise exception 'Este documento ya se envió 3 veces hoy; entrégalo por otro medio' using errcode = '22023';
  end if;
  insert into privado.correos_documento_erp (id, clase, referencia_id, destinatario, operador_id, sha256_pdf)
  values (p_id, p_clase, p_referencia, p_correo, p_actor, p_sha256);
  return p_id;
end $$;

create function public.resolver_correo_documento_servicio(p_id uuid, p_proveedor_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update privado.correos_documento_erp set
    estado = case when p_proveedor_id is null then 'incierto' else 'aceptado' end,
    proveedor_id = p_proveedor_id, resuelta = clock_timestamp()
  where id = p_id and estado = 'reservado';
  return found;
end $$;

-- Cotización (20261211160000): guarda el destinatario y admite otro intento si el anterior no salió.
create or replace function public.reservar_correo_cotizacion_servicio(p_id uuid,p_cotizacion uuid,p_actor uuid,p_revision integer,p_correo text,p_sha256 text)
returns uuid language plpgsql security definer set search_path='' as $$
declare q public.cotizaciones_erp; correo text;
begin
 if not exists(select 1 from public.perfiles where id=p_actor and activo and rol='admin' and not debe_cambiar_password) then
  raise exception 'Acceso denegado' using errcode='42501';
 end if;
 if p_id is null or p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' then
  raise exception 'Solicitud inválida' using errcode='22023';
 end if;
 select * into q from public.cotizaciones_erp where id=p_cotizacion for update;
 if not found or q.estado<>'enviada' or q.presupuesto_global or q.reemplazada_por is not null
    or q.vence<(now() at time zone 'America/Lima')::date or q.revision is distinct from p_revision
    or q.moneda<>'PEN' or q.cliente_id is null then
  raise exception 'Cotización no vigente o cambió la versión' using errcode='22023';
 end if;
 select c.correo into correo from public.clientes c where c.id=q.cliente_id for share;
 if correo is null or correo is distinct from p_correo then
  raise exception 'Cambió el destinatario; verifica el contacto del cliente' using errcode='22023';
 end if;
 if exists(select 1 from privado.envios_correo_erp e where e.clase='cotizacion' and e.referencia_id=q.id
   and e.estado<>'no_enviado') then
  raise exception 'Esta versión ya tiene un intento registrado; revisa el estado' using errcode='22023';
 end if;
 insert into privado.correos_cotizacion_erp(id,cotizacion_id,operador_id,revision,sha256_pdf,destinatario)
 values(p_id,q.id,p_actor,q.revision,p_sha256,p_correo);
 return p_id;
end $$;

create or replace function public.estado_correo_cotizacion_erp(p_cotizacion uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or privado.rol_sistema() is distinct from 'admin' then
  raise exception 'Acceso denegado' using errcode='42501';
 end if;
 return (select jsonb_build_object('estado',case e.estado when 'confirmado' then 'aceptado' else e.estado end,
   'registrada',e.registrada,'resuelta',e.resuelta)
 from privado.envios_correo_erp e where e.clase='cotizacion' and e.referencia_id=p_cotizacion
   and e.estado<>'no_enviado' order by e.registrada desc limit 1);
end $$;

-- Comprobante (20261218150000): guarda el destinatario y no cuenta los envíos que no salieron.
create or replace function public.estado_correo_comprobante_erp(p_venta uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or coalesce(privado.rol_sistema(), '') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'correo', privado.correo_cliente_venta(p_venta),
    'envios', coalesce((select jsonb_agg(jsonb_build_object(
        'estado', case e.estado when 'confirmado' then 'aceptado' else e.estado end,
        'registrada', e.registrada, 'resuelta', e.resuelta) order by e.registrada desc)
      from privado.envios_correo_erp e where e.clase = 'comprobante' and e.referencia_id = p_venta
        and e.estado <> 'no_enviado'), '[]'::jsonb));
end $$;

create or replace function public.reservar_correo_comprobante_servicio(
  p_id uuid, p_venta uuid, p_actor uuid, p_correo text, p_sha256 text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_cpe public.cpe_ventas_erp;
begin
  if not exists (select 1 from public.perfiles where id = p_actor and activo and rol in ('admin','caja')
      and not debe_cambiar_password) then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'Solicitud inválida' using errcode = '22023';
  end if;
  perform 1 from public.ventas_taller where id = p_venta and anulada is null for update;
  if not found then raise exception 'Venta no encontrada o anulada' using errcode = '22023'; end if;
  select * into v_cpe from public.cpe_ventas_erp where venta_id = p_venta;
  if not found or v_cpe.estado <> 'aceptado' then
    raise exception 'Solo se envía un comprobante aceptado por SUNAT' using errcode = '22023';
  end if;
  if privado.correo_cliente_venta(p_venta) is distinct from p_correo then
    raise exception 'Cambió el destinatario; verifica el correo del cliente' using errcode = '22023';
  end if;
  if exists (select 1 from privado.correos_comprobante_erp where cpe_id = v_cpe.id and estado = 'reservado') then
    raise exception 'Hay un envío en curso; revisa su estado' using errcode = '22023';
  end if;
  if (select count(*) from privado.envios_correo_erp e where e.clase = 'comprobante'
      and e.referencia_id = p_venta and e.estado <> 'no_enviado') >= 3 then
    raise exception 'Este comprobante ya se envió 3 veces; entrégalo por otro medio' using errcode = '22023';
  end if;
  insert into privado.correos_comprobante_erp (id, cpe_id, venta_id, operador_id, sha256_pdf, destinatario)
  values (p_id, v_cpe.id, p_venta, p_actor, p_sha256, p_correo);
  return p_id;
end $$;

-- Bandeja: los envíos del rango (hasta 1000) y todos los inciertos, sean de la fecha que sean.
create function public.correos_enviados_erp(p_desde date, p_hasta date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_filas jsonb;
  v_total bigint;
begin
  if auth.uid() is null or privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_desde is null or p_hasta is null or p_desde > p_hasta then
    raise exception 'Revisa el rango de fechas' using errcode = '22023';
  end if;
  with rango as (
    select e.* from privado.envios_correo_erp e
    where e.estado = 'incierto' or (e.registrada >= p_desde::timestamp at time zone 'America/Lima'
      and e.registrada < (p_hasta + 1)::timestamp at time zone 'America/Lima')
  ), elegidos as (
    select * from rango order by (estado = 'incierto') desc, registrada desc limit 1000
  )
  select (select count(*) from rango), coalesce(jsonb_agg(jsonb_build_object(
      'id', e.id, 'clase', e.clase, 'referencia', e.referencia_id, 'destinatario', e.destinatario,
      'registrada', e.registrada, 'estado', e.estado,
      'pedido_por', (select p.nombre from public.perfiles p where p.id = e.operador_id),
      'documento', case e.clase
        when 'cotizacion' then (select q.codigo || ' v' || q.version from public.cotizaciones_erp q where q.id = e.referencia_id)
        when 'comprobante' then (select c.serie || '-' || c.numero from public.cpe_ventas_erp c where c.venta_id = e.referencia_id)
        when 'orden_compra' then (select 'OC-' || c.numero || ' · ' || c.proveedor_nombre from public.compras_erp c where c.id = e.referencia_id)
        when 'estado_cuenta' then (select c.nombre from public.clientes c where c.id = e.referencia_id)
        when 'reporte' then (select p.reporte || ':' || s.periodo from public.reportes_enviados_erp s
          join public.reportes_programados_erp p on p.id = s.programa_id where s.id = e.id)
        else (select v.placa from public.visitas x join public.vehiculos v on v.id = x.vehiculo_id where x.id = e.referencia_id)
      end) order by e.registrada desc), '[]'::jsonb)
  into v_total, v_filas from elegidos e;
  return jsonb_build_object('total', v_total, 'filas', v_filas);
end $$;

create function public.revisar_correo_erp(p_id uuid, p_salio boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_clase text;
  v_limite timestamptz := clock_timestamp() - interval '10 minutes';
begin
  if auth.uid() is null or privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or p_salio is null then
    raise exception 'Indica si el correo salió' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 20261224));
  -- Una reserva a medias se cierra aquí, para que una respuesta tardía ya no la cambie.
  update privado.correos_cotizacion_erp set estado = 'incierto', resuelta = clock_timestamp()
    where id = p_id and estado = 'reservado' and registrada < v_limite;
  update privado.correos_comprobante_erp set estado = 'incierto', resuelta = clock_timestamp()
    where id = p_id and estado = 'reservado' and registrada < v_limite;
  update privado.correos_documento_erp set estado = 'incierto', resuelta = clock_timestamp()
    where id = p_id and estado = 'reservado' and registrada < v_limite;
  update public.reportes_enviados_erp set estado = 'incierto', resuelto = clock_timestamp()
    where id = p_id and estado = 'reservado' and registrado < v_limite;
  select e.clase into v_clase from privado.envios_correo_erp e where e.id = p_id and e.estado = 'incierto';
  if not found then
    raise exception 'Ese envío ya no está por revisar' using errcode = '22023';
  end if;
  if v_clase = 'reporte' and not p_salio then
    -- La tarea diaria lo vuelve a intentar si su periodo sigue vigente.
    update public.reportes_enviados_erp set estado = 'fallido', resuelto = clock_timestamp(),
      detalle = 'Revisado: no estaba en Enviados.' where id = p_id;
    return;
  end if;
  insert into privado.revisiones_correo_erp (id, salio, revisado_por) values (p_id, p_salio, auth.uid());
end $$;

revoke all on function privado.puede_enviar_documento(text, text),
  privado.correo_de_documento(text, uuid),
  privado.impedimento_documento(text, uuid),
  public.definir_correo_proveedor_erp(uuid, text),
  public.estado_correo_documento_erp(text, uuid),
  public.reservar_correo_documento_servicio(uuid, text, uuid, uuid, text, text),
  public.resolver_correo_documento_servicio(uuid, uuid),
  public.correos_enviados_erp(date, date),
  public.revisar_correo_erp(uuid, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.definir_correo_proveedor_erp(uuid, text),
  public.estado_correo_documento_erp(text, uuid),
  public.correos_enviados_erp(date, date),
  public.revisar_correo_erp(uuid, boolean) to authenticated;
grant execute on function public.reservar_correo_documento_servicio(uuid, text, uuid, uuid, text, text),
  public.resolver_correo_documento_servicio(uuid, uuid) to service_role;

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
      ('20261224100000','correo_documentos');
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
