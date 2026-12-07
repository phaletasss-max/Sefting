-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261207100800_reportes_inventario_gerencia.sql … 20261207100800_reportes_inventario_gerencia.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.reporte_cxp_erp(text)') is not null) then
    raise exception 'Falta una migración anterior (20261207100700_reportes_cxp). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.reportes_inventario_gerencia(text)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207100800_reportes_inventario_gerencia.sql
-- ---------------------------------------------------------------------

-- PT-13.3: rotación operativa por producto y stock crítico disponible actual.
-- Rotación aproximada en unidades = salidas netas / promedio de saldo inicial y final.
-- No confundir con rotación contable (costo de ventas / inventario promedio en soles).
-- El inventario histórico incluye tránsito, que sigue siendo propiedad de la empresa.
-- El stock disponible actual excluye tránsito y descuenta las reservas activas.
create function public.reportes_inventario_gerencia(p_periodo text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_hoy date := (now() at time zone 'America/Lima')::date;
  v_inicio date;
  v_corte date;
  v_reporte jsonb;
begin
  if auth.uid() is null or privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  if p_periodo is null or p_periodo !~ '^(20[0-9]{2}|2100)-(0[1-9]|1[0-2])$'
    or p_periodo > to_char(v_hoy,'YYYY-MM') then
    raise exception 'Selecciona un periodo válido' using errcode='22023';
  end if;
  v_inicio := (p_periodo || '-01')::date;
  v_corte := least(v_hoy,(v_inicio+interval '1 month')::date-1);
  with inicial as (
    select i.producto_id,sum(i.cantidad) as cantidad
    from privado.inventario_valorizado_erp(v_inicio-1) i group by i.producto_id
  ), final as (
    select i.producto_id,sum(i.cantidad) as cantidad
    from privado.inventario_valorizado_erp(v_corte) i group by i.producto_id
  ), movimientos as (
    select m.producto_id,
      coalesce(sum(-m.variacion) filter (where m.tipo in ('venta','consumo') and m.variacion<0),0) as salidas,
      coalesce(sum(m.variacion) filter (where m.tipo in ('devolucion','consumo') and m.variacion>0),0) as retornos
    from public.movimientos_stock_erp m
    where m.fecha >= (v_inicio::timestamp at time zone 'America/Lima')
      and m.fecha < ((v_corte+1)::timestamp at time zone 'America/Lima')
      and m.tipo in ('venta','devolucion','consumo')
    group by m.producto_id
  ), cantidades as (
    select p.legacy_id as producto_id,p.nombre,p.unidad,
      coalesce(i.cantidad,0) as inicial,coalesce(f.cantidad,0) as final,
      coalesce(m.salidas,0) as salidas,coalesce(m.retornos,0) as retornos
    from public.productos p
    left join inicial i on i.producto_id=p.legacy_id
    left join final f on f.producto_id=p.legacy_id
    left join movimientos m on m.producto_id=p.legacy_id
    where p.tipo='almacenable'
      and (coalesce(i.cantidad,0)<>0 or coalesce(f.cantidad,0)<>0
        or coalesce(m.salidas,0)<>0 or coalesce(m.retornos,0)<>0)
  ), rotacion as (
    select c.*,c.salidas-c.retornos as neto,
      (c.inicial+c.final)/2 as promedio,
      case when c.inicial+c.final>0 and c.salidas>=c.retornos
        then round(2*(c.salidas-c.retornos)/(c.inicial+c.final),4) end as rotacion
    from cantidades c
  ), fisicos as (
    select s.producto_id,sum(s.cantidad) as fisico
    from public.saldos_stock_erp s join public.almacenes a on a.codigo=s.almacen
    where a.activo and not a.virtual group by s.producto_id
  ), reservados as (
    select r.producto_id,sum(r.cantidad-r.consumida) as reservado
    from public.reservas_stock_erp r join public.almacenes a on a.codigo=r.almacen
    where r.estado='activa' and a.activo and not a.virtual group by r.producto_id
  ), disponibilidad as (
    select p.legacy_id as producto_id,p.nombre,p.unidad,
      coalesce(f.fisico,0) as fisico,coalesce(r.reservado,0) as reservado,
      coalesce(f.fisico,0)-coalesce(r.reservado,0) as disponible,
      p.stock_minimo,p.stock_maximo
    from public.productos p
    left join fisicos f on f.producto_id=p.legacy_id
    left join reservados r on r.producto_id=p.legacy_id
    where p.activo and p.tipo='almacenable' and p.stock_minimo is not null
  ), criticos as (
    select d.*,greatest(coalesce(d.stock_maximo,d.stock_minimo)-d.disponible,0) as sugerido
    from disponibilidad d where d.disponible<=d.stock_minimo
  )
  select jsonb_build_object(
    'periodo',p_periodo,'corte',v_corte,'stock_fecha',v_hoy,
    'total_rotacion',(select count(*) from rotacion),
    'total_criticos',(select count(*) from criticos),
    'rotacion',coalesce((select jsonb_agg(to_jsonb(r) order by r.rotacion desc nulls last,r.producto_id)
      from (select * from rotacion order by rotacion desc nulls last,producto_id limit 1000) r),'[]'::jsonb),
    'criticos',coalesce((select jsonb_agg(to_jsonb(c) order by c.disponible-c.stock_minimo,c.producto_id)
      from (select * from criticos order by disponible-stock_minimo,producto_id limit 1000) c),'[]'::jsonb)
  ) into v_reporte;
  return v_reporte;
end $$;
revoke all on function public.reportes_inventario_gerencia(text) from public, anon, authenticated, service_role;
grant execute on function public.reportes_inventario_gerencia(text) to authenticated;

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
      ('20261207100800','reportes_inventario_gerencia');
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
