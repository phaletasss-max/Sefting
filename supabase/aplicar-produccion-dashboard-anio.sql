-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261203002100_dashboard_anio.sql … 20261203002100_dashboard_anio.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regclass('public.notas_credito_erp') is not null) then
    raise exception 'Falta una migración anterior (20261203002000_notas_credito). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.dashboard_erp(text, integer)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261203002100_dashboard_anio.sql
-- ---------------------------------------------------------------------

-- Dashboard por año y comparación con el mismo periodo del año anterior.
--   · dashboard_erp(vista, año): el año en curso muestra los últimos 12 meses; un año cerrado,
--     de enero a diciembre.
--   · Corrige el doble descuento de devoluciones: una devolución deja la venta anulada, que ya
--     queda fuera del total, así que su importe no se vuelve a restar.
--   · La vista RUC excluye las ventas con nota de crédito aceptada por SUNAT.
-- dashboard_erp(vista) se conserva y usa el año en curso.

create function public.dashboard_erp(p_vista text, p_anio integer) returns jsonb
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
      select v.id, v.total, v.registrada,
        exists (
          select 1 from public.cpe_ventas_erp c
          where c.venta_id = v.id and c.ambiente = 'produccion' and c.estado = 'aceptado'
        ) and not exists (
          select 1 from public.notas_credito_erp n
          where n.venta_id = v.id and n.ambiente = 'produccion' and n.estado = 'aceptado'
        ) as fiscal
      from public.ventas_taller v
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
        sum(i.cantidad) as cantidad, sum(i.subtotal) as base
      from public.ventas_taller_items i
      join vigentes v on v.id = i.venta_id
      left join public.productos p on p.legacy_id = i.producto_id
      where v.registrada >= v_desde and v.registrada < v_hasta
      group by coalesce(p.nombre, i.descripcion), i.tipo
      order by sum(i.cantidad) desc, sum(i.subtotal) desc, 1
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
      'cxp_pendiente', coalesce((select sum(c.total) from public.compras_erp c where c.recibida_en is not null), 0)
        - coalesce((select sum(p.importe) from public.pagos_proveedor_erp p), 0),
      'productos_activos', (select count(*) from public.productos where activo and tipo = 'almacenable'),
      'servicios_activos', (select count(*) from public.productos where activo and tipo = 'servicio'),
      'caja_efectivo', (select efectivo from caja),
      'caja_turnos_abiertos', (select turnos from caja),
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

create or replace function public.dashboard_erp(p_vista text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select public.dashboard_erp(p_vista, extract(year from now() at time zone 'America/Lima')::integer);
$$;

revoke all on function public.dashboard_erp(text, integer) from public, anon, authenticated, service_role;
grant execute on function public.dashboard_erp(text, integer) to authenticated;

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
      ('20261203002100','dashboard_anio');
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
