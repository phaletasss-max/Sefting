-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261218140000_limpieza_intentos_enlace.sql … 20261218140000_limpieza_intentos_enlace.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regclass('public.notas_credito_parciales_erp') is not null) then
    raise exception 'Falta una migración anterior (20261218130000_nota_credito_parcial). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.limpiar_intentos_enlace_servicio()') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261218140000_limpieza_intentos_enlace.sql
-- ---------------------------------------------------------------------

-- PT-24.2: limpieza periódica de los contadores de intentos de los enlaces del cliente.
-- privado.intentos_enlace_cliente solo guarda el límite de 20 intentos por minuto e IP: son
-- contadores técnicos, no registros del negocio. Pasada una hora ya no limitan nada y solo
-- acumulan IP. La evidencia de las respuestas (respuestas_enlace_cliente) no se toca: su plazo
-- de conservación lo decide el negocio.
create function public.limpiar_intentos_enlace_servicio()
returns integer language plpgsql security definer set search_path = '' as $$
declare v integer;
begin
  delete from privado.intentos_enlace_cliente where ventana < clock_timestamp() - interval '1 hour';
  get diagnostics v = row_count;
  return v;
end $$;
revoke all on function public.limpiar_intentos_enlace_servicio() from public, anon, authenticated, service_role;
grant execute on function public.limpiar_intentos_enlace_servicio() to service_role;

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
      ('20261218140000','limpieza_intentos_enlace');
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
