-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261210172000_archivo_fiscal_privado.sql … 20261210172000_archivo_fiscal_privado.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.registros_inventario_revision_erp(date)') is not null) then
    raise exception 'Falta una migración anterior (20261210170000_registros_inventario_revision). Aplica primero las migraciones previas.';
  end if;
  if exists (select 1 from storage.buckets where id='archivo-fiscal' and public=false) then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261210172000_archivo_fiscal_privado.sql
-- ---------------------------------------------------------------------

-- PT-14.3: copia privada de archivos originales del proveedor; no altera el estado fiscal.
-- Solo el servidor (service_role) sube. No existen permisos de escritura de clientes.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('archivo-fiscal','archivo-fiscal',false,8388608,array['application/octet-stream']);
create policy sefting_archivo_fiscal_lectura on storage.objects for select to authenticated
  using (bucket_id='archivo-fiscal' and (select privado.rol_sistema()) in ('admin','caja'));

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
      ('20261210172000','archivo_fiscal_privado');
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
