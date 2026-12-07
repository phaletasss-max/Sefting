-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261207102900_enlaces_aprobacion_cliente.sql … 20261207102900_enlaces_aprobacion_cliente.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.convertir_adicionales_ot_erp(uuid,uuid,jsonb)') is not null) then
    raise exception 'Falta una migración anterior (20261207102800_conversion_adicionales_repuestos). Aplica primero las migraciones previas.';
  end if;
  if to_regclass('privado.enlaces_cliente') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207102900_enlaces_aprobacion_cliente.sql
-- ---------------------------------------------------------------------

-- PT-24.2: capacidad de acceso opaca, revocable, de un solo uso para adicionales enviados.
-- Solo el servidor de la landing invoca lectura/respuesta con service_role.
-- El token nunca se almacena ni se devuelve desde la base. No habilita envíos en producción.
create table privado.enlaces_cliente (
 id uuid primary key default gen_random_uuid(),
 adicional_id uuid not null references privado.borradores_adicionales_ot(id),
 huella text not null unique check(huella ~ '^[0-9a-f]{64}$'),
 emitido_por uuid not null references public.perfiles(id),
 emitido timestamptz not null default clock_timestamp(),
 vence timestamptz not null,
 revocado timestamptz,
 usado timestamptz,
 check(vence>emitido)
);
create unique index enlace_cliente_activo on privado.enlaces_cliente(adicional_id) where revocado is null and usado is null;
create table privado.intentos_enlace_cliente (
 ip inet not null,
 ventana timestamptz not null,
 intentos integer not null check(intentos>0),
 primary key(ip,ventana)
);
create table privado.respuestas_enlace_cliente (
 id uuid primary key references privado.enlaces_cliente(id),
 adicional_id uuid not null unique references privado.borradores_adicionales_ot(id),
 nombre text not null check(length(nombre) between 3 and 120),
 aprobadas integer[] not null,
 ip inet not null,
 agente text not null check(length(agente)<=512),
 registrada timestamptz not null default clock_timestamp()
);
alter table privado.enlaces_cliente enable row level security;
alter table privado.intentos_enlace_cliente enable row level security;
alter table privado.respuestas_enlace_cliente enable row level security;
revoke all on privado.enlaces_cliente,privado.intentos_enlace_cliente,privado.respuestas_enlace_cliente from public,anon,authenticated,service_role;

-- No atribuir al empleado una decisión tomada por el poseedor del enlace.
alter table privado.borradores_adicionales_ot add column respuesta_enlace_id uuid unique references privado.enlaces_cliente(id);
alter table privado.borradores_adicionales_ot drop constraint adicional_ot_estado_coherente;
alter table privado.borradores_adicionales_ot add constraint adicional_ot_estado_coherente check(
 (estado='borrador' and enviada is null and resuelta is null and cardinality(aprobadas)=0 and respuesta_enlace_id is null)
 or (estado='enviada' and enviada is not null and enviada_por is not null and vence is not null
   and estado_previo is not null and resuelta is null and cardinality(aprobadas)=0 and respuesta_enlace_id is null)
 or (estado in ('aprobada','rechazada') and enviada is not null and resuelta is not null
   and ((resuelta_por is not null)<>(respuesta_enlace_id is not null)) and firmante is not null and motivo is not null
   and ((estado='aprobada' and cardinality(aprobadas)>0) or (estado='rechazada' and cardinality(aprobadas)=0)))
);

create function public.emitir_enlace_adicional_erp(p_adicional uuid,p_orden uuid,p_huella text,p_horas integer)
returns uuid language plpgsql security definer set search_path='' as $$
declare b privado.borradores_adicionales_ot; nuevo uuid;
begin
 if auth.uid() is null or coalesce(privado.rol_sistema(),'') not in ('admin','vendedor') then
   raise exception 'Acceso denegado' using errcode='42501';
 end if;
 if p_huella is null or p_huella !~ '^[0-9a-f]{64}$' or p_horas is null or p_horas not between 1 and 72 then
   raise exception 'Enlace inválido' using errcode='22023';
 end if;
 perform privado.bloquear_visita_de_ot(p_orden);
 select * into b from privado.borradores_adicionales_ot where id=p_adicional and orden_id=p_orden for update;
 if not found or b.estado<>'enviada' or b.vence<(now() at time zone 'America/Lima')::date then
   raise exception 'Solo se comparte un adicional enviado y vigente' using errcode='22023';
 end if;
 update privado.enlaces_cliente set revocado=clock_timestamp() where adicional_id=b.id and revocado is null and usado is null;
 insert into privado.enlaces_cliente(adicional_id,huella,emitido_por,vence)
 values(b.id,p_huella,auth.uid(),least(clock_timestamp()+make_interval(hours=>p_horas),((b.vence+1)::timestamp at time zone 'America/Lima')))
 returning id into nuevo;
 return nuevo;
end $$;
revoke all on function public.emitir_enlace_adicional_erp(uuid,uuid,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.emitir_enlace_adicional_erp(uuid,uuid,text,integer) to authenticated;

create function public.revocar_enlace_adicional_erp(p_adicional uuid,p_orden uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or coalesce(privado.rol_sistema(),'') not in ('admin','vendedor') then
   raise exception 'Acceso denegado' using errcode='42501';
 end if;
 perform privado.bloquear_visita_de_ot(p_orden);
 perform 1 from privado.borradores_adicionales_ot where id=p_adicional and orden_id=p_orden for update;
 if not found then raise exception 'Adicional no encontrado' using errcode='22023'; end if;
 update privado.enlaces_cliente set revocado=clock_timestamp() where adicional_id=p_adicional and revocado is null and usado is null;
end $$;
revoke all on function public.revocar_enlace_adicional_erp(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.revocar_enlace_adicional_erp(uuid,uuid) to authenticated;

-- Rate limit compartido por IP, tanto vistas como respuestas. Retorno NULL/false en lugar de
-- lanzar excepción para conservar el contador. El servidor debe entregar la IP de confianza.
create function privado.permitir_intento_enlace(p_ip inet) returns boolean
language plpgsql set search_path='' as $$
declare n int; v timestamptz:=date_trunc('minute',clock_timestamp());
begin
 if p_ip is null or masklen(p_ip)<>(case family(p_ip) when 4 then 32 else 128 end) then return false; end if;
 insert into privado.intentos_enlace_cliente(ip,ventana,intentos) values(p_ip,v,1)
 on conflict(ip,ventana) do update set intentos=least(privado.intentos_enlace_cliente.intentos+1,21)
 returning intentos into n;
 return n<=20;
end $$;
revoke all on function privado.permitir_intento_enlace(inet) from public,anon,authenticated,service_role;

create function public.ver_cotizacion_publica(p_huella text,p_ip inet) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if not privado.permitir_intento_enlace(p_ip) then return null; end if;
 return (select jsonb_build_object('vence',e.vence,'subtotal',b.subtotal,'igv',b.igv,'total',b.total,
   'condiciones',b.condiciones,'garantia',b.garantia,
   'lineas',(select jsonb_agg(jsonb_build_object('orden',(l->>'orden')::int,'descripcion',l->>'descripcion',
      'cantidad',(l->>'cantidad')::numeric,'unidad',l->>'unidad','total',(l->>'total')::numeric) order by (l->>'orden')::int)
      from jsonb_array_elements(b.lineas) l))
 from privado.enlaces_cliente e join privado.borradores_adicionales_ot b on b.id=e.adicional_id
 join public.ordenes_trabajo o on o.id=b.orden_id join public.visitas v on v.id=o.visita_id
 join public.cotizaciones_erp q on q.id=b.principal_id
 where e.huella=p_huella and e.revocado is null and e.usado is null and e.vence>clock_timestamp()
   and b.estado='enviada' and b.vence>=(now() at time zone 'America/Lima')::date
   and o.estado='esperando_aprobacion' and v.estado='en_proceso' and v.salida is null
   and v.cotizacion_aprobada_id=q.id and q.estado='aprobada' and q.revision=b.principal_revision);
end $$;
revoke all on function public.ver_cotizacion_publica(text,inet) from public,anon,authenticated,service_role;
grant execute on function public.ver_cotizacion_publica(text,inet) to service_role;

create function public.responder_cotizacion_publica(p_huella text,p_ip inet,p_agente text,p_aprobar boolean,p_lineas integer[],p_nombre text)
returns boolean language plpgsql security definer set search_path='' as $$
declare
 e privado.enlaces_cliente;
 b privado.borradores_adicionales_ot;
 v public.visitas;
 o public.ordenes_trabajo;
 q public.cotizaciones_erp;
 elegidas integer[];
 nombre text:=btrim(coalesce(p_nombre,''));
 destino text;
begin
 if not privado.permitir_intento_enlace(p_ip) then return false; end if;
 if p_aprobar is null or p_lineas is null or cardinality(p_lineas)>100 or length(nombre) not between 3 and 120 then return false; end if;
 select coalesce(array_agg(x order by x),'{}') into elegidas from unnest(p_lineas) x;
 if cardinality(elegidas)<>(select count(distinct x) from unnest(elegidas) x) or p_aprobar<>(cardinality(elegidas)>0) then return false; end if;
 select * into e from privado.enlaces_cliente where huella=p_huella and revocado is null and usado is null and vence>clock_timestamp();
 if not found then return false; end if;
 select * into b from privado.borradores_adicionales_ot where id=e.adicional_id;
 v:=privado.bloquear_visita_de_ot(b.orden_id);
 select * into o from public.ordenes_trabajo where id=b.orden_id for update;
 select * into b from privado.borradores_adicionales_ot where id=e.adicional_id for update;
 select * into e from privado.enlaces_cliente where id=e.id for update;
 if e.revocado is not null or e.usado is not null or e.vence<=clock_timestamp()
   or b.estado<>'enviada' or b.vence<(now() at time zone 'America/Lima')::date
   or o.estado<>'esperando_aprobacion' or v.estado<>'en_proceso' or v.salida is not null then return false; end if;
 select * into q from public.cotizaciones_erp where id=b.principal_id for share;
 if q.id is distinct from v.cotizacion_aprobada_id or q.revision is distinct from b.principal_revision or q.estado<>'aprobada' then return false; end if;
 if exists(select 1 from unnest(elegidas) x where not exists(select 1 from jsonb_array_elements(b.lineas) l where (l->>'orden')::int=x)) then return false; end if;
 destino:=case when p_aprobar then 'aprobada' else 'rechazada' end;
 insert into privado.respuestas_enlace_cliente(id,adicional_id,nombre,aprobadas,ip,agente)
 values(e.id,b.id,nombre,elegidas,p_ip,left(coalesce(p_agente,''),512));
 update privado.enlaces_cliente set usado=clock_timestamp() where id=e.id;
 update privado.borradores_adicionales_ot set estado=destino,resuelta=clock_timestamp(),resuelta_por=null,
   respuesta_enlace_id=e.id,firmante=nombre,motivo='Respuesta mediante enlace del cliente',aprobadas=elegidas where id=b.id;
 perform set_config('sefting.ot_nota','Respuesta del cliente mediante enlace',true);
 update public.ordenes_trabajo set estado=b.estado_previo,estado_desde=now() where id=o.id;
 perform privado.registrar_evento_ot(o.id,'cotizacion','Respuesta del cliente mediante enlace: '||destino);
 return true;
end $$;
revoke all on function public.responder_cotizacion_publica(text,inet,text,boolean,integer[],text) from public,anon,authenticated,service_role;
grant execute on function public.responder_cotizacion_publica(text,inet,text,boolean,integer[],text) to service_role;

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
      ('20261207102900','enlaces_aprobacion_cliente');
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
