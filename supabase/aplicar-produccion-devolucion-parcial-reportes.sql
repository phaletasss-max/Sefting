-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261207101600_devolucion_parcial_reportes.sql … 20261207101600_devolucion_parcial_reportes.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (coalesce((select strpos(p.prosrc,'ajuste_devolucion_parcial')>0 from pg_proc p where p.oid=to_regprocedure('privado.movimientos_cuenta_cliente(uuid)')),false)) then
    raise exception 'Falta una migración anterior (20261207101500_devolucion_parcial_cxc). Aplica primero las migraciones previas.';
  end if;
  if to_regclass('public.ajustes_devolucion_parcial_erp') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207101600_devolucion_parcial_reportes.sql
-- ---------------------------------------------------------------------

-- PT-09.2: importes netos de venta para gestión; documentos originales inmutables.
-- Vista de resumen sin costos, datos de pago ni motivo. Acceso idéntico a ventas.
-- Reportes gerenciales/dash usan fecha original y neto vigente (no registro fiscal histórico).
-- Indicadores de ventas conservan su criterio de movimientos del periodo.
create view public.ajustes_devolucion_parcial_erp with (security_barrier=true) as
select d.venta_id,d.registrada,d.base_cent::numeric/100 as base_ajuste,
  d.igv_cent::numeric/100 as igv_ajuste,(d.base_cent+d.igv_cent)::numeric/100 as total_ajuste,
  d.reembolso_cent::numeric/100 as reembolso
from privado.devoluciones_parciales_erp d
where (select privado.rol_sistema()) in ('admin','vendedor','caja');
revoke all on public.ajustes_devolucion_parcial_erp from public,anon,authenticated,service_role;
grant select on public.ajustes_devolucion_parcial_erp to authenticated;

create or replace view public.resumen_ventas_taller with (security_invoker = true) as
select v.id, v.numero, v.cotizacion_id, v.visita_id, v.cliente, v.documento, v.placa,
  v.subtotal, v.igv, v.total, v.registrada, v.registrada_por,
  c.cobrado - coalesce(d.importe, 0) - coalesce(a.reembolso,0) as cobrado,
  case when v.anulada is null then v.total - c.cobrado - coalesce(a.total_ajuste-a.reembolso,0) else 0 end as saldo,
  v.anulada, v.motivo_anulacion, c.cobrado as cobrado_bruto,
  coalesce(d.importe, 0)+coalesce(a.reembolso,0) as devuelto, d.id as devolucion_id,
  coalesce(a.total_ajuste,0) as ajuste_parcial, v.total-coalesce(a.total_ajuste,0) as total_neto,
  coalesce(a.reembolso,0) as reembolso_parcial
from public.ventas_taller v
cross join lateral (
  select coalesce(sum(importe), 0) as cobrado from public.ventas_taller_cobros where venta_id = v.id
) c
left join public.devoluciones_mostrador d on d.venta_id = v.id
left join public.ajustes_devolucion_parcial_erp a on a.venta_id=v.id;

create or replace view public.ventas_demo_ruc_erp with (security_barrier = true) as
select v.id, v.numero, v.cliente, v.documento, v.placa, v.visita_id, v.registrada,
  v.subtotal, v.igv, v.total,
  case when v.anulada is null then v.total - c.cobrado - coalesce(a.total_ajuste-a.reembolso,0) else 0 end as saldo,
  v.anulada,
  exists (
    select 1 from public.cpe_ventas_erp e
    where e.venta_id = v.id and e.ambiente = 'produccion' and e.estado = 'aceptado'
  ) and not exists (
    select 1 from public.notas_credito_erp n
    where n.venta_id = v.id and n.ambiente = 'produccion' and n.estado = 'aceptado'
  ) as fiscal,
  coalesce(a.total_ajuste,0) as ajuste_parcial,v.total-coalesce(a.total_ajuste,0) as total_neto
from public.ventas_taller v
left join public.ajustes_devolucion_parcial_erp a on a.venta_id=v.id
cross join lateral (
  select coalesce(sum(k.importe), 0) as cobrado
  from public.ventas_taller_cobros k where k.venta_id = v.id
) c
where (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja');

create or replace function public.indicadores_ventas_taller() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_mes timestamp := date_trunc('month', now() at time zone 'America/Lima');
  v_desde timestamptz := v_mes at time zone 'America/Lima';
  v_hasta timestamptz := (v_mes + interval '1 month') at time zone 'America/Lima';
  v_anterior timestamptz := (v_mes - interval '1 month') at time zone 'America/Lima';
  v_anio timestamptz := date_trunc('year', v_mes) at time zone 'America/Lima';
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','vendedor','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return (select jsonb_build_object(
    'ventas_mes', coalesce(sum(v.total) filter (where v.registrada >= v_desde and v.registrada < v_hasta), 0)
      - coalesce(sum(v.total) filter (where v.anulada >= v_desde and v.anulada < v_hasta), 0)
      - (select coalesce(sum(total_ajuste),0) from public.ajustes_devolucion_parcial_erp where registrada>=v_desde and registrada<v_hasta),
    'ventas_mes_anterior', coalesce(sum(v.total) filter (where v.registrada >= v_anterior and v.registrada < v_desde), 0)
      - coalesce(sum(v.total) filter (where v.anulada >= v_anterior and v.anulada < v_desde), 0)
      - (select coalesce(sum(total_ajuste),0) from public.ajustes_devolucion_parcial_erp where registrada>=v_anterior and registrada<v_desde),
    'ventas_anio', coalesce(sum(v.total) filter (where v.registrada >= v_anio and v.registrada < v_hasta), 0)
      - coalesce(sum(v.total) filter (where v.anulada >= v_anio and v.anulada < v_hasta), 0)
      - (select coalesce(sum(total_ajuste),0) from public.ajustes_devolucion_parcial_erp where registrada>=v_anio and registrada<v_hasta),
    'cobros_mes', (select coalesce(sum(importe), 0) from public.ventas_taller_cobros where registrado >= v_desde and registrado < v_hasta)
      - (select coalesce(sum(importe), 0) from public.devoluciones_mostrador where registrada >= v_desde and registrada < v_hasta)
      - (select coalesce(sum(reembolso),0) from public.ajustes_devolucion_parcial_erp where registrada>=v_desde and registrada<v_hasta),
    'saldo_pendiente', coalesce(sum(v.total) filter (where v.anulada is null), 0)
      - (select coalesce(sum(c.importe), 0) from public.ventas_taller_cobros c
        join public.ventas_taller s on s.id = c.venta_id where s.anulada is null)
      - (select coalesce(sum(total_ajuste-reembolso),0) from public.ajustes_devolucion_parcial_erp)
  ) from public.ventas_taller v);
end $$;

create or replace function public.dashboard_erp(p_vista text, p_anio integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_ahora timestamp := now() at time zone 'America/Lima';
  v_actual integer := extract(year from v_ahora)::integer;
  v_hoy timestamptz := date_trunc('day', v_ahora) at time zone 'America/Lima';
  v_ruc boolean := p_vista = 'ruc';
  v_desde timestamptz;
  v_hasta timestamptz;
  v_desde_ant timestamptz;
  v_hasta_ant timestamptz;
  v_mes_final timestamp;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_vista, '') not in ('demo', 'ruc') or p_anio is null or p_anio not between 2000 and v_actual then
    raise exception 'Vista o año inválido' using errcode = '22023';
  end if;

  v_desde := make_timestamp(p_anio, 1, 1, 0, 0, 0) at time zone 'America/Lima';
  v_desde_ant := make_timestamp(p_anio - 1, 1, 1, 0, 0, 0) at time zone 'America/Lima';
  if p_anio = v_actual then
    v_hasta := now();
    v_hasta_ant := (v_ahora - interval '1 year') at time zone 'America/Lima';
    v_mes_final := date_trunc('month', v_ahora);
  else
    v_hasta := make_timestamp(p_anio + 1, 1, 1, 0, 0, 0) at time zone 'America/Lima';
    v_hasta_ant := v_desde;
    v_mes_final := make_timestamp(p_anio, 12, 1, 0, 0, 0);
  end if;

  return (
    with ventas as (
      select v.id, v.total-coalesce(a.total_ajuste,0) as total, v.registrada,
        exists (
          select 1 from public.cpe_ventas_erp c
          where c.venta_id = v.id and c.ambiente = 'produccion' and c.estado = 'aceptado'
        ) and not exists (
          select 1 from public.notas_credito_erp n
          where n.venta_id = v.id and n.ambiente = 'produccion' and n.estado = 'aceptado'
        ) as fiscal
      from public.ventas_taller v
      left join public.ajustes_devolucion_parcial_erp a on a.venta_id=v.id
      where v.anulada is null
    ),
    vigentes as (
      select * from ventas where not v_ruc or fiscal
    ),
    compras as (
      select c.total, c.recibida_en from public.compras_erp c where c.recibida_en is not null
    ),
    meses as (
      select generate_series(v_mes_final - interval '11 months', v_mes_final, interval '1 month') as mes
    ),
    serie as (
      select to_char(m.mes, 'YYYY-MM') as mes,
        coalesce((select sum(total) from vigentes
          where registrada >= m.mes at time zone 'America/Lima'
            and registrada < (m.mes + interval '1 month') at time zone 'America/Lima'), 0) as ventas,
        coalesce((select sum(total) from compras
          where recibida_en >= m.mes at time zone 'America/Lima'
            and recibida_en < (m.mes + interval '1 month') at time zone 'America/Lima'), 0) as compras
      from meses m
    ),
    top as (
      select coalesce(p.nombre, i.descripcion) as nombre, i.tipo,
        sum(i.cantidad-coalesce(l.cantidad_mil::numeric/1000,0)) as cantidad, sum(i.subtotal-coalesce(l.base_cent::numeric/100,0)) as base
      from public.ventas_taller_items i
      join vigentes v on v.id = i.venta_id
      left join privado.devoluciones_parciales_lineas_erp l on l.linea_id=i.id
      left join public.productos p on p.legacy_id = i.producto_id
      where v.registrada >= v_desde and v.registrada < v_hasta
      group by coalesce(p.nombre, i.descripcion), i.tipo
      order by cantidad desc, base desc, 1
      limit 10
    ),
    cpe as (
      select c.estado, count(*) as cantidad, coalesce(sum(v.total), 0) as importe
      from public.cpe_ventas_erp c join public.ventas_taller v on v.id = c.venta_id
      where c.ambiente = 'produccion'
        and c.fecha_emision >= make_date(p_anio, 1, 1) and c.fecha_emision < make_date(p_anio + 1, 1, 1)
      group by c.estado
    ),
    caja as (
      select coalesce(sum(r.efectivo_esperado), 0) as efectivo, count(*) as turnos
      from public.resumen_turnos_caja r where r.cerrada is null
    ),
    cobros_hoy as (
      select c.medio, sum(c.importe) as importe from public.ventas_taller_cobros c
      join vigentes v on v.id = c.venta_id
      where c.registrado >= v_hoy
      group by c.medio
    ),
    anios as (
      select v_actual as anio
      union select extract(year from registrada at time zone 'America/Lima')::integer from public.ventas_taller
      union select extract(year from recibida_en at time zone 'America/Lima')::integer from compras
    )
    select jsonb_build_object(
      'vista', p_vista,
      'anio', p_anio,
      'anio_en_curso', p_anio = v_actual,
      'anios', (select jsonb_agg(anio order by anio desc) from anios where anio between 2000 and v_actual),
      'generado', now(),
      'regimen_tributario', (select regimen_tributario from public.empresa where legacy_id = 'config-empresa'),
      'ruc', (select ruc from public.empresa where legacy_id = 'config-empresa'),
      'ventas_anio', coalesce((select sum(total) from vigentes where registrada >= v_desde and registrada < v_hasta), 0),
      'ventas_cantidad_anio', (select count(*) from vigentes where registrada >= v_desde and registrada < v_hasta),
      'ventas_anio_anterior', coalesce((select sum(total) from vigentes where registrada >= v_desde_ant and registrada < v_hasta_ant), 0),
      'ventas_totales_anio', coalesce((select sum(total) from ventas where registrada >= v_desde and registrada < v_hasta), 0),
      'ventas_fiscales_anio', coalesce((select sum(total) from ventas where fiscal and registrada >= v_desde and registrada < v_hasta), 0),
      'ventas_hoy', coalesce((select sum(total) from vigentes where registrada >= v_hoy), 0),
      'compras_anio', coalesce((select sum(total) from compras where recibida_en >= v_desde and recibida_en < v_hasta), 0),
      'compras_cantidad_anio', (select count(*) from compras where recibida_en >= v_desde and recibida_en < v_hasta),
      'compras_anio_anterior', coalesce((select sum(total) from compras where recibida_en >= v_desde_ant and recibida_en < v_hasta_ant), 0),
      'cxp_pendiente', coalesce((select sum(saldo) from public.resumen_cxp_erp),0)
        + coalesce((select sum(saldo) from public.resumen_cxp_manual_erp),0),
      'cxp_compras',coalesce((select sum(saldo) from public.resumen_cxp_erp),0),
      'cxp_manual',coalesce((select sum(saldo) from public.resumen_cxp_manual_erp),0),
      'cxp_saldo_favor',coalesce((select sum(saldo_favor) from public.resumen_cxp_erp),0),
      'productos_activos', (select count(*) from public.productos where activo and tipo = 'almacenable'),
      'servicios_activos', (select count(*) from public.productos where activo and tipo = 'servicio'),
      'caja_efectivo', (select efectivo from caja),
      'caja_turnos_abiertos', (select turnos from caja),
      'reembolsos_parciales_hoy', coalesce((select sum(a.reembolso) from public.ajustes_devolucion_parcial_erp a join vigentes v on v.id=a.venta_id where a.registrada>=v_hoy),0),
      'cxc_pendiente', coalesce((select sum(r.saldo) from public.resumen_ventas_taller r join vigentes v on v.id=r.id),0),
      'cobros_hoy', coalesce((select jsonb_object_agg(medio, importe) from cobros_hoy), '{}'::jsonb),
      'cpe', coalesce((select jsonb_object_agg(estado, jsonb_build_object('cantidad', cantidad, 'importe', importe)) from cpe), '{}'::jsonb),
      'doce_meses', coalesce((select jsonb_agg(jsonb_build_object(
          'mes', mes, 'ventas', ventas, 'compras', compras, 'diferencia', ventas - compras) order by mes) from serie), '[]'::jsonb),
      'top_productos', coalesce((select jsonb_agg(jsonb_build_object(
          'nombre', nombre, 'tipo', tipo, 'cantidad', cantidad, 'base', base)
          order by cantidad desc, base desc, nombre) from top), '[]'::jsonb)
    )
  );
end $$;

create or replace function public.reportes_ventas_gerencia(p_vista text, p_periodo text)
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
    select v.id, v.numero, v.cliente, v.subtotal-coalesce(a.base_ajuste,0) as subtotal, v.igv-coalesce(a.igv_ajuste,0) as igv, v.total-coalesce(a.total_ajuste,0) as total,
      coalesce(v.cliente_mostrador_id, vi.cliente_id) as cliente_id
    from public.ventas_taller v
    join public.ventas_demo_ruc_erp d on d.id=v.id
    left join public.ajustes_devolucion_parcial_erp a on a.venta_id=v.id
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
    select i.venta_id, i.tipo, i.descripcion, i.subtotal-coalesce(l.base_cent::numeric/100,0) as subtotal
    from public.ventas_taller_items i join ventas v on v.id=i.venta_id
    left join privado.devoluciones_parciales_lineas_erp l on l.linea_id=i.id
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

create or replace function public.reportes_ventas_mecanicos(p_vista text,p_periodo text)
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
    select v.id,d.total_neto as total,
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
      ('20261207101600','devolucion_parcial_reportes');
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
