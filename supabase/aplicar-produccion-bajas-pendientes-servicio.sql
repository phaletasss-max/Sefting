-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261218120000_bajas_pendientes_servicio.sql … 20261218120000_bajas_pendientes_servicio.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regclass('public.bajas_cpe_erp') is not null) then
    raise exception 'Falta una migración anterior (20261218110000_comunicacion_baja). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.bajas_pendientes_servicio(text)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261218120000_bajas_pendientes_servicio.sql
-- ---------------------------------------------------------------------

-- PT-14.4 y PT-14.2: la consulta automática del servidor también sigue las comunicaciones de
-- baja que quedaron pendientes en el proveedor. Solo consulta: nunca vuelve a enviar una baja.
-- Mismas reglas que pendientes_fiscales_servicio: PSE conocido, mismo ambiente, estados no
-- terminales, enfriamiento de 5 minutos y como máximo 3 por ejecución.
create function public.bajas_pendientes_servicio(p_ambiente text)
returns table(id uuid, tipo text, serie text, numero integer, fecha_emision date, actualizada timestamptz)
language sql stable security definer set search_path = '' as $$
  select b.id, c.tipo, c.serie, c.numero, c.fecha_emision, b.actualizada
  from public.bajas_cpe_erp b
  join public.cpe_ventas_erp c on c.id = b.cpe_id
  where p_ambiente in ('pruebas','produccion') and b.ambiente = p_ambiente and b.proveedor = 'pse'
    and b.estado in ('enviando','pendiente','incierto')
    and b.actualizada <= now() - interval '5 minutes'
  order by b.actualizada, b.id
  limit 3;
$$;
revoke all on function public.bajas_pendientes_servicio(text) from public, anon, authenticated, service_role;
grant execute on function public.bajas_pendientes_servicio(text) to service_role;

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
      ('20261218120000','bajas_pendientes_servicio');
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
