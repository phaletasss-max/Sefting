-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261214200000_lectura_agrupada_archivos_firma.sql … 20261214200000_lectura_agrupada_archivos_firma.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.archivo_version_firma_erp(uuid,boolean)') is not null) then
    raise exception 'Falta una migración anterior (20261211184000_archivo_version_firma_acta). Aplica primero las migraciones previas.';
  end if;
  if not exists (
    select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname='empresa_publica'
      and coalesce(c.reloptions, array[]::text[]) @> array['security_invoker=true']
  ) then
    raise exception 'Falta una migración anterior (20261214190000_vistas_seguras_invocador). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.archivos_versiones_firma_acta_erp(uuid,text)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261214200000_lectura_agrupada_archivos_firma.sql
-- ---------------------------------------------------------------------

-- PT-20: lectura agrupada del estado de archivo para evitar una RPC por firma.
-- Devuelve solo metadatos; los bytes del PDF siguen disponibles únicamente por firma.
create function public.archivos_versiones_firma_acta_erp(p_visita uuid,p_tipo text)
returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or coalesce(privado.rol_sistema(),'') not in ('admin','vendedor','caja') then
  raise exception 'Acceso denegado' using errcode='42501';
 end if;
 if p_tipo is null or p_tipo not in ('ingreso','salida') then
  raise exception 'Tipo de acta inválido' using errcode='22023';
 end if;
 return coalesce((
  select jsonb_agg(jsonb_build_object(
   'firma',v.firma_id,
   'sha256',a.sha256,
   'registrada',a.registrada,
   'bytes',case when a.firma_id is null then null else octet_length(a.pdf) end,
   'anulada',f.anulada
  ) order by v.registrada desc,v.firma_id)
  from (
   select * from privado.versiones_firma_acta
   where visita_id=p_visita and tipo=p_tipo
   order by registrada desc,firma_id limit 50
  ) v
  join public.firmas_acta f on f.id=v.firma_id
  left join privado.archivos_version_firma_acta a on a.firma_id=v.firma_id
 ),'[]'::jsonb);
end $$;
revoke all on function public.archivos_versiones_firma_acta_erp(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.archivos_versiones_firma_acta_erp(uuid,text) to authenticated;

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
      ('20261214200000','lectura_agrupada_archivos_firma');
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
