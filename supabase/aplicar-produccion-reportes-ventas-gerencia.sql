-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261207100600_reportes_ventas_gerencia.sql … 20261207100600_reportes_ventas_gerencia.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.guardar_bahia_erp(uuid,text,integer,boolean,boolean)') is not null) then
    raise exception 'Falta una migración anterior (20261207100500_configuracion_ubicaciones). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.reportes_ventas_gerencia(text,text)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207100600_reportes_ventas_gerencia.sql
-- ---------------------------------------------------------------------

-- PT-13.3: reportes gerenciales de ventas vigentes por cliente y artículo/servicio.
-- Usa la misma clasificación fiscal de ventas_demo_ruc_erp y fecha de registro Lima.
-- No es un registro fiscal histórico: las anulaciones vigentes quedan fuera.
-- No atribuye impuestos ni diferencias de cabecera a líneas por prorrateo.
create function public.reportes_ventas_gerencia(p_vista text, p_periodo text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_desde date;
  v_hasta date;
  v_resultado jsonb;
begin
  if auth.uid() is null or privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_vista is null or p_vista not in ('demo','ruc')
    or p_periodo is null or p_periodo !~ '^(20[0-9]{2}|2100)-(0[1-9]|1[0-2])$'
    or p_periodo > to_char(now() at time zone 'America/Lima','YYYY-MM') then
    raise exception 'Selecciona una vista y un periodo válido' using errcode = '22023';
  end if;
  v_desde := (p_periodo || '-01')::date;
  v_hasta := (v_desde + interval '1 month')::date;

  with ventas as (
    select v.id, v.numero, v.cliente, v.subtotal, v.igv, v.total,
      coalesce(v.cliente_mostrador_id, vi.cliente_id) as cliente_id
    from public.ventas_taller v
    join public.ventas_demo_ruc_erp d on d.id=v.id
    left join public.visitas vi on vi.id=v.visita_id
    where v.anulada is null
      and v.registrada >= (v_desde::timestamp at time zone 'America/Lima')
      and v.registrada < (v_hasta::timestamp at time zone 'America/Lima')
      and (p_vista='demo' or d.fiscal)
  ), clientes as (
    select coalesce(v.cliente_id, case when v.cliente_id is null then v.id end)::text as clave,
      case when v.cliente_id is null then min(v.cliente) || ' (NV-' || min(v.numero) || ')'
        else coalesce(min(c.nombre),min(v.cliente)) end as nombre,
      count(*) as ventas, sum(v.total) as total
    from ventas v left join public.clientes c on c.id=v.cliente_id
    group by v.cliente_id, case when v.cliente_id is null then v.id end
  ), lineas as (
    select i.venta_id, i.tipo, i.descripcion, i.subtotal
    from public.ventas_taller_items i join ventas v on v.id=i.venta_id
  ), articulos as (
    select l.tipo,l.descripcion as nombre,count(distinct l.venta_id) as ventas,
      count(*) as lineas, sum(l.subtotal) as base
    from lineas l group by l.tipo,l.descripcion
  ), diferencias as (
    select v.id, v.subtotal-coalesce(sum(l.subtotal),0) as diferencia
    from ventas v left join lineas l on l.venta_id=v.id
    group by v.id,v.subtotal
  )
  select jsonb_build_object(
    'vista',p_vista,'periodo',p_periodo,
    'ventas',(select count(*) from ventas),
    'total',coalesce((select sum(total) from ventas),0),
    'base_cabeceras',coalesce((select sum(subtotal) from ventas),0),
    'base_lineas',coalesce((select sum(subtotal) from lineas),0),
    'ventas_con_diferencia',(select count(*) from diferencias where diferencia<>0),
    'total_clientes',(select count(*) from clientes),
    'total_articulos',(select count(*) from articulos),
    'clientes',coalesce((select jsonb_agg(to_jsonb(c) order by c.total desc,c.clave)
      from (select * from clientes order by total desc,clave limit 1000) c),'[]'::jsonb),
    'articulos',coalesce((select jsonb_agg(to_jsonb(a) order by a.base desc,a.tipo,a.nombre)
      from (select * from articulos order by base desc,tipo,nombre limit 1000) a),'[]'::jsonb)
  ) into v_resultado;
  return v_resultado;
end $$;

revoke all on function public.reportes_ventas_gerencia(text,text)
  from public, anon, authenticated, service_role;
grant execute on function public.reportes_ventas_gerencia(text,text) to authenticated;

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
      ('20261207100600','reportes_ventas_gerencia');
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
