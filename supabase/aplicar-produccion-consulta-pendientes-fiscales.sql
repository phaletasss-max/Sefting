-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261210174000_consulta_pendientes_fiscales.sql … 20261210174000_consulta_pendientes_fiscales.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (exists (select 1 from storage.buckets where id='archivo-fiscal' and public=false)) then
    raise exception 'Falta una migración anterior (20261210172000_archivo_fiscal_privado). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.pendientes_fiscales_servicio(text)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261210174000_consulta_pendientes_fiscales.sql
-- ---------------------------------------------------------------------

-- PT-14.4: consulta exclusiva del servidor, sin emitir ni reservar correlativos.
-- Solo PSE conocido, mismo ambiente, documentos no terminales y enfriamiento de 5 minutos.
create function public.pendientes_fiscales_servicio(p_ambiente text)
returns table(id uuid,tipo text,serie text,numero integer,fecha_emision date,actualizada timestamptz)
language sql stable security definer set search_path='' as $$
  select q.id,q.tipo,q.serie,q.numero,q.fecha_emision,q.actualizada
  from (
    select c.id,c.tipo,c.serie,c.numero,c.fecha_emision,c.actualizada
    from public.cpe_ventas_erp c
    where c.ambiente=p_ambiente and c.proveedor='pse' and c.estado in ('enviando','pendiente','incierto')
    union all
    select n.id,'nota_credito'::text,n.serie,n.numero,n.fecha_emision,n.actualizada
    from public.notas_credito_erp n
    where n.ambiente=p_ambiente and n.proveedor='pse' and n.estado in ('enviando','pendiente','incierto')
  ) q
  where p_ambiente in ('pruebas','produccion') and q.actualizada <= now()-interval '5 minutes'
  order by q.actualizada,q.id limit 3;
$$;
revoke all on function public.pendientes_fiscales_servicio(text) from public,anon,authenticated,service_role;
grant execute on function public.pendientes_fiscales_servicio(text) to service_role;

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
      ('20261210174000','consulta_pendientes_fiscales');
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
