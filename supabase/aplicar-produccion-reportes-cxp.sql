-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261207100700_reportes_cxp.sql … 20261207100700_reportes_cxp.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.reportes_ventas_gerencia(text,text)') is not null) then
    raise exception 'Falta una migración anterior (20261207100600_reportes_ventas_gerencia). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.reporte_cxp_erp(text)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207100700_reportes_cxp.sql
-- ---------------------------------------------------------------------

-- PT-13.3: consolidación de cuentas por pagar actuales, compras y obligaciones manuales.
create function public.reporte_cxp_erp(p_estado text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_hoy date := (now() at time zone 'America/Lima')::date;
  v_reporte jsonb;
begin
  if auth.uid() is null or coalesce(privado.rol_sistema(),'') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_estado is null or p_estado not in ('pendientes','todas') then
    raise exception 'Estado inválido' using errcode = '22023';
  end if;
  with base as (
    select 'compra'::text as origen, c.id, 'OC-' || c.numero as referencia,
      c.proveedor_nombre as acreedor, coalesce(c.referencia_proveedor,'') as concepto,
      (c.recibida_en at time zone 'America/Lima')::date as fecha, c.vence,
      c.total, c.pagado, c.saldo
    from public.resumen_cxp_erp c
    union all
    select 'manual', c.id, 'CP-' || c.numero, c.acreedor, c.concepto,
      c.emitida, c.vence, c.total, c.pagado, c.saldo
    from public.resumen_cxp_manual_erp c
  ), filtradas as (
    select * from base b where p_estado='todas' or b.saldo>0
  )
  select jsonb_build_object(
    'estado',p_estado,'corte',v_hoy,
    'cantidad',(select count(*) from filtradas),
    'saldo_total',coalesce((select sum(saldo) from filtradas),0),
    'saldo_compras',coalesce((select sum(saldo) from filtradas where origen='compra'),0),
    'saldo_manual',coalesce((select sum(saldo) from filtradas where origen='manual'),0),
    'saldo_vencido',coalesce((select sum(saldo) from filtradas where vence<v_hoy and saldo>0),0),
    'filas',coalesce((select jsonb_agg(to_jsonb(f) order by f.vence nulls last,f.origen,f.id)
      from (select * from filtradas order by vence nulls last,origen,id limit 1000) f),'[]'::jsonb)
  ) into v_reporte;
  return v_reporte;
end $$;
revoke all on function public.reporte_cxp_erp(text) from public, anon, authenticated, service_role;
grant execute on function public.reporte_cxp_erp(text) to authenticated;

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
      ('20261207100700','reportes_cxp');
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
