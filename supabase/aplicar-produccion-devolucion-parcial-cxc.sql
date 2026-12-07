-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261207101500_devolucion_parcial_cxc.sql … 20261207101500_devolucion_parcial_cxc.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('privado.ejecutar_devolucion_parcial_erp(uuid)') is not null) then
    raise exception 'Falta una migración anterior (20261207101400_nucleo_devolucion_parcial). Aplica primero las migraciones previas.';
  end if;
  if coalesce((select strpos(p.prosrc,'ajuste_devolucion_parcial')>0 from pg_proc p where p.oid=to_regprocedure('privado.movimientos_cuenta_cliente(uuid)')),false) then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207101500_devolucion_parcial_cxc.sql
-- ---------------------------------------------------------------------

-- PT-09.2 / PT-28.2: conciliación de la primera devolución parcial en CxC y estado de cuenta.
-- El documento original sigue intacto. El corte histórico solo incorpora devoluciones
-- ejecutadas antes del fin del día en Lima. La devolución y el reembolso son movimientos
-- distintos; no se registra una devolución de dinero ficticia por la parte no cobrada.
create or replace function public.cuentas_por_cobrar_erp(
  p_vista text, p_corte date, p_buscar text, p_tramo integer, p_limite integer, p_desde integer
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_hoy date := (now() at time zone 'America/Lima')::date;
  v_corte date := coalesce(p_corte, v_hoy);
  v_fin timestamptz;
  v_vista text := coalesce(nullif(p_vista, ''), 'demo');
  v_buscar text := lower(btrim(coalesce(p_buscar, '')));
  v_limite integer := coalesce(p_limite, 25);
  v_desde integer := coalesce(p_desde, 0);
  v_resultado jsonb;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','vendedor','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if v_vista not in ('demo','ruc') then
    raise exception 'Vista inválida: usa demo o ruc' using errcode = '22023';
  end if;
  if v_corte > v_hoy or v_corte < date '2000-01-01' then
    raise exception 'La fecha de corte no puede ser futura' using errcode = '22023';
  end if;
  if p_tramo is not null and p_tramo not between 0 and 3 then
    raise exception 'Tramo de antigüedad inválido' using errcode = '22023';
  end if;
  if v_limite not between 1 and 10000 or v_desde not between 0 and 1000000 or length(v_buscar) > 80 then
    raise exception 'Paginación o búsqueda inválida' using errcode = '22023';
  end if;
  v_fin := (v_corte + 1)::timestamp at time zone 'America/Lima';

  with base as (
    select v.id, v.numero, v.registrada, v.total, v.documento, v.placa,
      coalesce(v.cliente_mostrador_id, vi.cliente_id) as cliente_id,
      coalesce(c.nombre, v.cliente) as cliente,
      v.total - coalesce((select (d.base_cent+d.igv_cent-d.reembolso_cent)::numeric/100
        from privado.devoluciones_parciales_erp d where d.venta_id=v.id and d.registrada<v_fin),0)
      - coalesce((
        select sum(k.importe) from public.ventas_taller_cobros k
        where k.venta_id = v.id and k.registrado < v_fin
      ), 0) as saldo,
      v_corte - (v.registrada at time zone 'America/Lima')::date as dias
    from public.ventas_taller v
    left join public.visitas vi on vi.id = v.visita_id
    left join public.clientes c on c.id = coalesce(v.cliente_mostrador_id, vi.cliente_id)
    where v.registrada < v_fin
      and (v.anulada is null or v.anulada >= v_fin)
      and (v_vista = 'demo' or (
        exists (select 1 from public.cpe_ventas_erp e
          where e.venta_id = v.id and e.ambiente = 'produccion' and e.estado = 'aceptado')
        and not exists (select 1 from public.notas_credito_erp n
          where n.venta_id = v.id and n.ambiente = 'produccion' and n.estado = 'aceptado')))
  ), pendientes as (
    select b.*, case when b.dias <= 30 then 0 when b.dias <= 60 then 1 when b.dias <= 90 then 2 else 3 end as tramo
    from base b where b.saldo > 0
  ), filtradas as (
    select * from pendientes p
    where (p_tramo is null or p.tramo = p_tramo)
      and (v_buscar = '' or lower(concat_ws(' ', p.cliente, p.documento, p.placa, 'NV-' || p.numero))
        like '%' || v_buscar || '%')
  ), clientes as (
    select f.cliente_id, min(f.cliente) as cliente, min(f.documento) as documento,
      jsonb_build_array(
        coalesce(sum(f.saldo) filter (where f.tramo = 0), 0),
        coalesce(sum(f.saldo) filter (where f.tramo = 1), 0),
        coalesce(sum(f.saldo) filter (where f.tramo = 2), 0),
        coalesce(sum(f.saldo) filter (where f.tramo = 3), 0)) as tramos,
      sum(f.saldo) as total, count(*) as ventas,
      coalesce((select sum(privado.disponible_adelanto(a.id)) from public.adelantos_erp a
        where f.cliente_id is not null and a.cliente_id = f.cliente_id
          and coalesce(a.destino, '') <> 'devolucion'), 0) as saldo_favor
    from filtradas f
    -- Las ventas sin cliente registrado se listan una por una.
    group by f.cliente_id, case when f.cliente_id is null then f.id end
  )
  select jsonb_build_object(
    'corte', v_corte,
    'vista', v_vista,
    'total', coalesce((select sum(saldo) from pendientes), 0),
    'cantidad_total', (select count(*) from pendientes),
    'saldos', jsonb_build_array(
      coalesce((select sum(saldo) from filtradas where tramo = 0), 0),
      coalesce((select sum(saldo) from filtradas where tramo = 1), 0),
      coalesce((select sum(saldo) from filtradas where tramo = 2), 0),
      coalesce((select sum(saldo) from filtradas where tramo = 3), 0)),
    'total_filtrado', coalesce((select sum(saldo) from filtradas), 0),
    'cantidad', (select count(*) from filtradas),
    'clientes', coalesce((select jsonb_agg(jsonb_build_object(
        'cliente_id', k.cliente_id, 'cliente', k.cliente, 'documento', k.documento, 'tramos', k.tramos,
        'total', k.total, 'ventas', k.ventas, 'saldo_favor', k.saldo_favor
      ) order by k.total desc, k.cliente) from clientes k), '[]'::jsonb),
    'ventas', coalesce((select jsonb_agg(to_jsonb(p) order by p.registrada, p.id) from (
        select f.id, f.numero, f.registrada, f.cliente_id, f.cliente, f.documento, f.placa, f.total, f.saldo,
          f.dias, f.tramo
        from filtradas f order by f.registrada, f.id offset v_desde limit v_limite
      ) p), '[]'::jsonb)
  ) into v_resultado;
  return v_resultado;
end $$;


create or replace function privado.movimientos_cuenta_cliente(p_cliente uuid)
returns table (
  fecha timestamptz, orden int, tipo text, documento text, venta_id uuid, cargo numeric, abono numeric,
  detalle text, id text
) language sql stable security definer set search_path = '' as $$
  with ventas as (
    select v.* from public.ventas_taller v
    left join public.visitas vi on vi.id = v.visita_id
    where coalesce(v.cliente_mostrador_id, vi.cliente_id) = p_cliente
  ),
  cobros as (
    select c.*, a.codigo as adelanto_codigo, a.cliente_id as adelanto_cliente
    from public.ventas_taller_cobros c
    left join public.adelantos_erp a on a.id = c.adelanto_id
    where c.venta_id in (select id from ventas)
  )
  select v.registrada, 1, 'venta', 'NV-' || v.numero, v.id, v.total, 0::numeric,
    coalesce(v.placa, 'Mostrador'), v.id::text
  from ventas v
  union all
  select v.anulada, 5, 'anulacion', 'NV-' || v.numero, v.id, 0, v.total,
    coalesce((select 'Nota de crédito ' || n.serie || '-' || n.numero from public.notas_credito_erp n
      where n.venta_id = v.id and n.estado = 'aceptado'), v.motivo_anulacion),
    v.id::text || '-anulacion'
  from ventas v where v.anulada is not null
  union all
  select c.registrado, 3,
    case when c.adelanto_id is not null and c.adelanto_cliente is not distinct from p_cliente
      then 'aplicacion' else 'cobro' end,
    'NV-' || v.numero, v.id, 0,
    case when c.adelanto_id is not null and c.adelanto_cliente is not distinct from p_cliente
      then 0 else c.importe end,
    case when c.adelanto_id is not null
      then c.adelanto_codigo || ' aplicado: S/ ' || to_char(c.importe, 'FM999999990.00')
      else c.medio || coalesce(' · ' || c.referencia, '') end,
    c.id::text
  from cobros c join ventas v on v.id = c.venta_id
  union all
  select d.registrada, 4, 'devolucion', 'NV-' || v.numero, v.id, d.importe, 0, d.motivo, d.id::text
  from public.devoluciones_mostrador d join ventas v on v.id = d.venta_id
  union all
  select d.registrada, 5, 'ajuste_devolucion_parcial', 'NV-' || v.numero, v.id, 0::numeric,
    (d.base_cent+d.igv_cent)::numeric/100, s.motivo, d.id::text||'-ajuste'
  from privado.devoluciones_parciales_erp d join ventas v on v.id=d.venta_id
  join privado.solicitudes_devolucion_parcial_erp s on s.id=d.id
  union all
  select d.registrada, 6, 'reembolso_parcial', 'NV-' || v.numero, v.id,
    d.reembolso_cent::numeric/100, 0::numeric, 'Reembolso en efectivo de devolución parcial', d.id::text||'-reembolso'
  from privado.devoluciones_parciales_erp d join ventas v on v.id=d.venta_id
  where d.reembolso_cent>0
  union all
  select a.registrado, 2, 'adelanto', a.codigo, null::uuid, 0, a.importe,
    a.documento || ' · ' || a.medio || coalesce(' · ' || a.referencia, ''), a.id::text
  from public.adelantos_erp a where a.cliente_id = p_cliente
  union all
  select a.liberado, 6, 'devolucion_adelanto', a.codigo, null::uuid, a.importe_devuelto, 0,
    a.motivo_liberacion, a.id::text || '-devolucion'
  from public.adelantos_erp a where a.cliente_id = p_cliente and a.destino = 'devolucion'
  union all
  -- Adelanto del cliente aplicado a la venta de otra persona (p. ej. tras una corrección).
  select c.registrado, 3, 'aplicacion_externa', a.codigo, c.venta_id, c.importe, 0,
    'Aplicado a NV-' || v.numero, c.id::text
  from public.ventas_taller_cobros c
  join public.adelantos_erp a on a.id = c.adelanto_id and a.cliente_id = p_cliente
  join public.ventas_taller v on v.id = c.venta_id
  where c.venta_id not in (select id from ventas);
$$;

create or replace function public.estado_cuenta_cliente(p_cliente uuid, p_desde date, p_hasta date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_cliente public.clientes;
  v_inicio timestamptz;
  v_fin timestamptz;
  v_resultado jsonb;
  v_saldo_ventas numeric;
  v_saldo_favor numeric;
  v_total numeric;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','vendedor','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_cliente from public.clientes where id = p_cliente;
  if not found then
    raise exception 'Cliente no encontrado' using errcode = '22023';
  end if;
  if p_desde is not null and p_hasta is not null and p_desde > p_hasta then
    raise exception 'La fecha inicial no puede ser posterior a la final' using errcode = '22023';
  end if;
  v_inicio := case when p_desde is not null then p_desde::timestamp at time zone 'America/Lima' end;
  v_fin := case when p_hasta is not null then (p_hasta + 1)::timestamp at time zone 'America/Lima' end;

  select coalesce(sum(case when v.anulada is null then v.total - coalesce(c.cobrado, 0) - coalesce((select (d.base_cent+d.igv_cent-d.reembolso_cent)::numeric/100 from privado.devoluciones_parciales_erp d where d.venta_id=v.id),0) else 0 end), 0)
  into v_saldo_ventas
  from public.ventas_taller v
  left join public.visitas vi on vi.id = v.visita_id
  left join lateral (select sum(k.importe) as cobrado from public.ventas_taller_cobros k where k.venta_id = v.id) c on true
  where coalesce(v.cliente_mostrador_id, vi.cliente_id) = p_cliente;
  select coalesce(sum(privado.disponible_adelanto(a.id)), 0) into v_saldo_favor
  from public.adelantos_erp a where a.cliente_id = p_cliente and coalesce(a.destino, '') <> 'devolucion';
  select coalesce(sum(m.cargo - m.abono), 0) into v_total from privado.movimientos_cuenta_cliente(p_cliente) m;

  with m as (
    select * from privado.movimientos_cuenta_cliente(p_cliente)
  ), rango as (
    select * from m
    where (v_inicio is null or m.fecha >= v_inicio) and (v_fin is null or m.fecha < v_fin)
  ), anterior as (
    select coalesce(sum(cargo - abono), 0) as saldo from m where v_inicio is not null and m.fecha < v_inicio
  )
  select jsonb_build_object(
    'cliente', jsonb_build_object('id', v_cliente.id, 'nombre', v_cliente.nombre, 'documento', v_cliente.documento,
      'activo', v_cliente.activo),
    'desde', p_desde,
    'hasta', p_hasta,
    'saldo_anterior', (select saldo from anterior),
    'movimientos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'fecha', s.fecha, 'tipo', s.tipo, 'documento', s.documento, 'venta_id', s.venta_id,
        'cargo', s.cargo, 'abono', s.abono, 'detalle', s.detalle, 'saldo', s.saldo
      ) order by s.fecha, s.orden, s.id)
      from (
        select r.*, (select saldo from anterior)
          + sum(r.cargo - r.abono) over (order by r.fecha, r.orden, r.id) as saldo
        from rango r
      ) s
    ), '[]'::jsonb),
    'totales', jsonb_build_object(
      'ventas', coalesce((select sum(cargo) from rango where tipo = 'venta'), 0),
      'anulaciones', coalesce((select sum(abono) from rango where tipo = 'anulacion'), 0),
      'cobros', coalesce((select sum(abono) from rango where tipo = 'cobro'), 0),
      'devoluciones', coalesce((select sum(cargo) from rango where tipo in ('devolucion','reembolso_parcial')), 0),
      'ajustes_devolucion_parcial', coalesce((select sum(abono) from rango where tipo='ajuste_devolucion_parcial'),0),
      'adelantos', coalesce((select sum(abono) from rango where tipo = 'adelanto'), 0),
      'adelantos_devueltos', coalesce((select sum(cargo) from rango where tipo in ('devolucion_adelanto','aplicacion_externa')), 0),
      'cargos', coalesce((select sum(cargo) from rango), 0),
      'abonos', coalesce((select sum(abono) from rango), 0)
    ),
    'saldo_final', (select saldo from anterior) + coalesce((select sum(cargo - abono) from rango), 0),
    'saldo_ventas', v_saldo_ventas,
    'saldo_favor', v_saldo_favor,
    'saldo', v_saldo_ventas - v_saldo_favor,
    'cuadra', v_total = v_saldo_ventas - v_saldo_favor
  ) into v_resultado;
  return v_resultado;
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
      ('20261207101500','devolucion_parcial_cxc');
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
