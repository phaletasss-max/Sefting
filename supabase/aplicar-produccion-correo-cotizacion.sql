-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261211160000_correo_cotizacion.sql … 20261211160000_correo_cotizacion.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.detalle_entrega_acta_erp(uuid)') is not null) then
    raise exception 'Falta una migración anterior (20261211154000_detalle_entrega_inmutable). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.reservar_correo_cotizacion_servicio(uuid,uuid,uuid,integer,text,text)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261211160000_correo_cotizacion.sql
-- ---------------------------------------------------------------------

-- PT-26.3: envío transaccional manual, una solicitud por versión de cotización.
-- Reserva anterior al transporte; nunca se reintenta automáticamente un resultado incierto.
-- Sin texto, PDF, destinatario, secretos ni respuesta del proveedor en la base.
create table privado.correos_cotizacion_erp (
 id uuid primary key,
 cotizacion_id uuid not null unique references public.cotizaciones_erp(id),
 operador_id uuid not null references public.perfiles(id),
 revision integer not null,
 sha256_pdf text not null check(sha256_pdf ~ '^[0-9a-f]{64}$'),
 registrada timestamptz not null default clock_timestamp(),
 resuelta timestamptz,
 estado text not null default 'reservado' check(estado in ('reservado','aceptado','incierto')),
 proveedor_id uuid,
 check((estado='aceptado')=(proveedor_id is not null)),
 check((estado='reservado')=(resuelta is null))
);
alter table privado.correos_cotizacion_erp enable row level security;
revoke all on privado.correos_cotizacion_erp from public,anon,authenticated,service_role;

create function public.reservar_correo_cotizacion_servicio(p_id uuid,p_cotizacion uuid,p_actor uuid,p_revision integer,p_correo text,p_sha256 text)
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
 if exists(select 1 from privado.correos_cotizacion_erp where cotizacion_id=q.id) then
  raise exception 'Esta versión ya tiene un intento registrado; revisa el estado' using errcode='22023';
 end if;
 insert into privado.correos_cotizacion_erp(id,cotizacion_id,operador_id,revision,sha256_pdf)
 values(p_id,q.id,p_actor,q.revision,p_sha256);
 return p_id;
end $$;
revoke all on function public.reservar_correo_cotizacion_servicio(uuid,uuid,uuid,integer,text,text) from public,anon,authenticated,service_role;
grant execute on function public.reservar_correo_cotizacion_servicio(uuid,uuid,uuid,integer,text,text) to service_role;

create function public.resolver_correo_cotizacion_servicio(p_id uuid,p_proveedor_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 update privado.correos_cotizacion_erp set
 estado=case when p_proveedor_id is null then 'incierto' else 'aceptado' end,
 proveedor_id=p_proveedor_id,resuelta=clock_timestamp()
 where id=p_id and estado='reservado';
 return found;
end $$;
revoke all on function public.resolver_correo_cotizacion_servicio(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.resolver_correo_cotizacion_servicio(uuid,uuid) to service_role;

create function public.estado_correo_cotizacion_erp(p_cotizacion uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or privado.rol_sistema() is distinct from 'admin' then
  raise exception 'Acceso denegado' using errcode='42501';
 end if;
 return (select jsonb_build_object('estado',c.estado,'registrada',c.registrada,'resuelta',c.resuelta)
 from privado.correos_cotizacion_erp c where c.cotizacion_id=p_cotizacion);
end $$;
revoke all on function public.estado_correo_cotizacion_erp(uuid) from public,anon,authenticated,service_role;
grant execute on function public.estado_correo_cotizacion_erp(uuid) to authenticated;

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
      ('20261211160000','correo_cotizacion');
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
