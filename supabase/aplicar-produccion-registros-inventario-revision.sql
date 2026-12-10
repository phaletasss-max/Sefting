-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261210170000_registros_inventario_revision.sql … 20261210170000_registros_inventario_revision.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='solicitudes_devolucion_parcial_erp' and strpos(p.prosrc,'motivo_bloqueo')>0)) then
    raise exception 'Falta una migración anterior (20261210164500_estado_propuestas_devolucion). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.registros_inventario_revision_erp(date)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261210170000_registros_inventario_revision.sql
-- ---------------------------------------------------------------------

-- PT-07.3 · Exportación de revisión mensual desde el kardex real.
-- No es un libro PLE: no infiere CUO, datos tributarios o códigos no registrados.
create function public.registros_inventario_revision_erp(p_mes date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_fin date;
  v_datos jsonb;
begin
  if auth.uid() is null or privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  if p_mes is null or not isfinite(p_mes) or extract(day from p_mes)<>1
    or p_mes >= date_trunc('month',now() at time zone 'America/Lima')::date then
    raise exception 'Elige un mes cerrado' using errcode='22023';
  end if;
  v_fin:=(p_mes+interval '1 month')::date-1;
  select coalesce(jsonb_agg(to_jsonb(f) order by f.producto,f.almacen,f.orden),'[]'::jsonb)
  into v_datos
  from (
    select pares.producto_id as producto, pares.almacen, p.nombre, p.unidad,
      k.*, coalesce(m.ajuste_valor,0) as ajuste_valor
    from (
      select distinct producto_id,almacen from public.movimientos_stock_erp
      where fecha < ((v_fin+1)::timestamp at time zone 'America/Lima')
    ) pares
    join public.productos p on p.legacy_id=pares.producto_id
    cross join lateral public.kardex_valorizado_erp(pares.producto_id,pares.almacen,p_mes,v_fin) k
    left join public.movimientos_stock_erp m on m.id=k.id
    where k.fila='movimiento' or k.saldo_cantidad<>0 or k.saldo_valor<>0
      or exists(select 1 from public.movimientos_stock_erp x
        where x.producto_id=pares.producto_id and x.almacen=pares.almacen
          and x.fecha >= (p_mes::timestamp at time zone 'America/Lima')
          and x.fecha < ((v_fin+1)::timestamp at time zone 'America/Lima'))
    order by pares.producto_id,pares.almacen,k.orden
    limit 20001
  ) f;
  if jsonb_array_length(v_datos)>20000 then
    raise exception 'El periodo supera 20000 filas: requiere una exportación por lotes' using errcode='22023';
  end if;
  return v_datos;
end $$;
revoke all on function public.registros_inventario_revision_erp(date) from public, anon, authenticated, service_role;
grant execute on function public.registros_inventario_revision_erp(date) to authenticated;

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
      ('20261210170000','registros_inventario_revision');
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
