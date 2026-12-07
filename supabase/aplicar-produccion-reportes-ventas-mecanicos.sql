-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261207100900_reportes_ventas_mecanicos.sql … 20261207100900_reportes_ventas_mecanicos.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.reportes_inventario_gerencia(text)') is not null) then
    raise exception 'Falta una migración anterior (20261207100800_reportes_inventario_gerencia). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.reportes_ventas_mecanicos(text,text)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207100900_reportes_ventas_mecanicos.sql
-- ---------------------------------------------------------------------

-- PT-13.3: atribución gerencial por responsable ACTUAL de la orden.
-- No es comisión ni reconstrucción histórica de quién ejecutó cada trabajo.
-- Cada venta vigente se clasifica exactamente una vez, sin repartir entre mecánicos.
create function public.reportes_ventas_mecanicos(p_vista text,p_periodo text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_inicio date;
  v_fin date;
  v_reporte jsonb;
begin
  if auth.uid() is null or privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  if p_vista is null or p_vista not in ('demo','ruc') or p_periodo is null
    or p_periodo !~ '^(20[0-9]{2}|2100)-(0[1-9]|1[0-2])$'
    or p_periodo>to_char(now() at time zone 'America/Lima','YYYY-MM') then
    raise exception 'Selecciona una vista y periodo válido' using errcode='22023';
  end if;
  v_inicio:=(p_periodo||'-01')::date;
  v_fin:=(v_inicio+interval '1 month')::date;
  with base as (
    select v.id,v.total,
      case when v.visita_id is null then 'mostrador'
        when o.operador_id is null then 'sin_responsable'
        else 'responsable' end as grupo,
      o.operador_id as responsable_id,
      case when v.visita_id is null then 'Mostrador'
        when o.operador_id is null then 'Taller sin responsable'
        else coalesce(p.nombre,'Responsable no identificado') end as nombre
    from public.ventas_taller v
    join public.ventas_demo_ruc_erp d on d.id=v.id
    left join public.ordenes_trabajo o on o.visita_id=v.visita_id
    left join public.perfiles p on p.id=o.operador_id
    where v.anulada is null
      and v.registrada >= (v_inicio::timestamp at time zone 'America/Lima')
      and v.registrada < (v_fin::timestamp at time zone 'America/Lima')
      and (p_vista='demo' or d.fiscal)
  ), agrupadas as (
    select grupo,responsable_id,nombre,count(*) as ventas,sum(total) as total
    from base group by grupo,responsable_id,nombre
  )
  select jsonb_build_object(
    'vista',p_vista,'periodo',p_periodo,
    'ventas',(select count(*) from base),
    'total',coalesce((select sum(total) from base),0),
    'grupos',coalesce((select jsonb_agg(to_jsonb(a) order by a.grupo,a.total desc,a.responsable_id)
      from agrupadas a),'[]'::jsonb)
  ) into v_reporte;
  return v_reporte;
end $$;
revoke all on function public.reportes_ventas_mecanicos(text,text) from public,anon,authenticated,service_role;
grant execute on function public.reportes_ventas_mecanicos(text,text) to authenticated;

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
      ('20261207100900','reportes_ventas_mecanicos');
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
