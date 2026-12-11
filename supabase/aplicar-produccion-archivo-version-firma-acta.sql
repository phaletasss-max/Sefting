-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261211184000_archivo_version_firma_acta.sql … 20261211184000_archivo_version_firma_acta.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.versiones_firma_acta_erp(uuid,text)') is not null) then
    raise exception 'Falta una migración anterior (20261211182000_snapshot_firma_acta). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.archivo_version_firma_erp(uuid,boolean)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261211184000_archivo_version_firma_acta.sql
-- ---------------------------------------------------------------------

-- PT-20: copia PDF posterior al registro de firma, identificada como reconstrucción.
-- Bytes acotados en tabla privada: creación y huella en la misma transacción.
-- No prueba que el PDF se mostró antes de firmar; no sustituye una firma criptográfica.
create table privado.archivos_version_firma_acta (
 firma_id uuid primary key references privado.versiones_firma_acta(firma_id),
 operador_id uuid not null references public.perfiles(id),
 registrada timestamptz not null default clock_timestamp(),
 pdf bytea not null check(octet_length(pdf) between 5 and 2097152),
 sha256 text not null check(sha256=encode(sha256(pdf),'hex')),
 manifiesto jsonb not null check(jsonb_typeof(manifiesto)='object')
);
alter table privado.archivos_version_firma_acta enable row level security;
revoke all on privado.archivos_version_firma_acta from public,anon,authenticated,service_role;
create trigger impedir_editar_archivo_version_firma before update or delete on privado.archivos_version_firma_acta
 for each row execute function privado.impedir_editar_version_firma_acta();

create function public.archivar_version_firma_servicio(p_firma uuid,p_actor uuid,p_pdf text,p_sha256 text,p_manifiesto jsonb)
returns text language plpgsql security definer set search_path='' as $$
declare
 v privado.versiones_firma_acta;
 a privado.archivos_version_firma_acta;
 bytes_pdf bytea;
begin
 if not exists(select 1 from public.perfiles where id=p_actor and activo and rol='admin' and not debe_cambiar_password) then
  raise exception 'Acceso denegado' using errcode='42501';
 end if;
 if p_pdf is null or length(p_pdf)>2796204 or p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$'
  or p_manifiesto is null or jsonb_typeof(p_manifiesto)<>'object' or pg_column_size(p_manifiesto)>32000
  or coalesce(p_manifiesto->>'firma','') !~ '^[0-9a-f]{64}$' or jsonb_typeof(p_manifiesto->'fotos') is distinct from 'object' then
  raise exception 'Archivo o manifiesto inválido' using errcode='22023';
 end if;
 bytes_pdf:=decode(p_pdf,'base64');
 if octet_length(bytes_pdf) not between 5 and 2097152 or substring(bytes_pdf from 1 for 5)<>convert_to('%PDF-','UTF8')
  or encode(sha256(bytes_pdf),'hex')<>p_sha256 then
  raise exception 'Integridad del PDF inválida' using errcode='22023';
 end if;
 select * into v from privado.versiones_firma_acta where firma_id=p_firma;
 if not found then raise exception 'Versión no encontrada' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended('archivo-firma:'||p_firma::text,0));
 select * into a from privado.archivos_version_firma_acta where firma_id=p_firma;
 if found then
  if a.sha256 is distinct from p_sha256 or a.manifiesto is distinct from p_manifiesto then
   raise exception 'Ya existe una copia archivada; no se sobrescribe' using errcode='22023';
  end if;
  return a.sha256;
 end if;
 perform 1 from public.firmas_acta where id=p_firma and anulada is null for share;
 if not found then raise exception 'Firma anulada; no archivar una copia nueva' using errcode='22023'; end if;
 if (select count(*) from jsonb_object_keys(p_manifiesto->'fotos'))<>jsonb_array_length(v.fotos)
   or exists(select 1 from jsonb_array_elements(v.fotos) f
     where coalesce(p_manifiesto->'fotos'->>(f->>'id'),'') !~ '^[0-9a-f]{64}$') then
   raise exception 'Manifiesto de evidencia incompleto' using errcode='22023';
 end if;
 insert into privado.archivos_version_firma_acta(firma_id,operador_id,pdf,sha256,manifiesto)
 values(p_firma,p_actor,bytes_pdf,p_sha256,p_manifiesto);
 return p_sha256;
end $$;
revoke all on function public.archivar_version_firma_servicio(uuid,uuid,text,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.archivar_version_firma_servicio(uuid,uuid,text,text,jsonb) to service_role;

create function public.archivo_version_firma_erp(p_firma uuid,p_contenido boolean default false) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or coalesce(privado.rol_sistema(),'') not in ('admin','vendedor','caja') then
  raise exception 'Acceso denegado' using errcode='42501';
 end if;
 return (select jsonb_build_object('firma',a.firma_id,'sha256',a.sha256,'registrada',a.registrada,
  'bytes',octet_length(a.pdf),'anulada',f.anulada,
  'pdf',case when p_contenido then replace(encode(a.pdf,'base64'),chr(10),'') end)
  from privado.archivos_version_firma_acta a join public.firmas_acta f on f.id=a.firma_id where a.firma_id=p_firma);
end $$;
revoke all on function public.archivo_version_firma_erp(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.archivo_version_firma_erp(uuid,boolean) to authenticated;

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
      ('20261211184000','archivo_version_firma_acta');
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
