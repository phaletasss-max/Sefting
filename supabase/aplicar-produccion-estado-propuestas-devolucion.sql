-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261210164500_estado_propuestas_devolucion.sql … 20261210164500_estado_propuestas_devolucion.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'mensajes_cliente' and column_name = 'estado_envio')) then
    raise exception 'Falta una migración anterior (20261210102500_trazabilidad_mensajes). Aplica primero las migraciones previas.';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='solicitudes_devolucion_parcial_erp' and strpos(p.prosrc,'motivo_bloqueo')>0) then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261210164500_estado_propuestas_devolucion.sql
-- ---------------------------------------------------------------------

-- PT-09.2: el historial debe usar el mismo snapshot que la ejecución.
-- Solo lectura: no activa devoluciones, no modifica cobros, stock ni caja.
create or replace function public.solicitudes_devolucion_parcial_erp(p_venta uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_ctx jsonb;
  v_error text;
  v_no_efectivo boolean;
begin
  if auth.uid() is null or coalesce(privado.rol_sistema(),'') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  begin
    v_ctx:=public.contexto_devolucion_parcial_erp(p_venta);
  exception when sqlstate '22023' then
    v_error:=sqlerrm;
  end;
  select exists(select 1 from public.ventas_taller_cobros c
    where c.venta_id=p_venta and c.medio<>'efectivo') into v_no_efectivo;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'propuesta',s.propuesta,'motivo',s.motivo,'registrada',s.registrada,
      'ejecutada',d.registrada,
      'otra_ejecutada',exists(select 1 from privado.devoluciones_parciales_erp x
        where x.venta_id=s.venta_id and x.id<>s.id and x.registrada>=s.registrada),
      'motivo_bloqueo',case
        when d.id is not null then null
        when v_error is not null then v_error
        when v_ctx is distinct from s.contexto then 'La venta cambió: genera una nueva propuesta'
        when (v_ctx->>'requiere_revision_fiscal')::boolean then 'Requiere nota de crédito parcial antes de ejecutar'
        when (s.propuesta->>'reembolso')::bigint>0 and v_no_efectivo then 'Reembolso no efectivo requiere conciliación por medio de pago'
        else null end
      ) order by s.registrada desc,s.id)
    from (select * from privado.solicitudes_devolucion_parcial_erp
      where venta_id=p_venta order by registrada desc,id limit 100) s
    left join privado.devoluciones_parciales_erp d on d.id=s.id
  ),'[]'::jsonb);
end $$;
revoke all on function public.solicitudes_devolucion_parcial_erp(uuid) from public, anon, authenticated, service_role;
grant execute on function public.solicitudes_devolucion_parcial_erp(uuid) to authenticated;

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
      ('20261210164500','estado_propuestas_devolucion');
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
