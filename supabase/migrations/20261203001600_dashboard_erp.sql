-- Dashboard general del ERP con dos vistas sobre la misma base:
--   demo: todas las ventas vigentes (internas y fiscales).
--   ruc:  solo ventas con comprobante aceptado por SUNAT en ambiente de producción.

alter table public.empresa
  add column regimen_tributario text
    check (regimen_tributario in ('NRUS', 'RER', 'RMT', 'GENERAL'));

create function public.actualizar_regimen_tributario(p_regimen text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_regimen, '') not in ('NRUS', 'RER', 'RMT', 'GENERAL') then
    raise exception 'Régimen inválido' using errcode = '22023';
  end if;
  update public.empresa set regimen_tributario = p_regimen where legacy_id = 'config-empresa';
  if not found then
    raise exception 'Primero registra los datos de la empresa' using errcode = '22023';
  end if;
  insert into public.auditoria(actor_id, tabla, registro_id, operacion, antes, despues)
  values (auth.uid(), 'empresa', md5('config-empresa')::uuid, 'UPDATE', null,
    jsonb_build_object('regimen_tributario', p_regimen));
  return p_regimen;
end $$;

create function public.dashboard_erp(p_vista text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_ahora timestamp := now() at time zone 'America/Lima';
  v_hoy timestamptz := date_trunc('day', v_ahora) at time zone 'America/Lima';
  v_anio timestamptz := date_trunc('year', v_ahora) at time zone 'America/Lima';
  v_ruc boolean := p_vista = 'ruc';
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_vista, '') not in ('demo', 'ruc') then
    raise exception 'Vista inválida' using errcode = '22023';
  end if;

  return (
    with ventas as (
      select v.id, v.total, v.registrada,
        exists (
          select 1 from public.cpe_ventas_erp c
          where c.venta_id = v.id and c.ambiente = 'produccion' and c.estado = 'aceptado'
        ) as fiscal
      from public.ventas_taller v
      where v.anulada is null
    ),
    vigentes as (
      select * from ventas where not v_ruc or fiscal
    ),
    devoluciones as (
      -- Sin nota de crédito integrada, las devoluciones solo restan en la vista demo.
      select d.importe, d.registrada from public.devoluciones_mostrador d
      where not v_ruc
    ),
    compras as (
      select c.total, c.recibida_en from public.compras_erp c where c.recibida_en is not null
    ),
    meses as (
      select generate_series(date_trunc('month', v_ahora) - interval '11 months',
        date_trunc('month', v_ahora), interval '1 month') as mes
    ),
    serie as (
      select to_char(m.mes, 'YYYY-MM') as mes,
        coalesce((select sum(total) from vigentes
          where registrada >= m.mes at time zone 'America/Lima'
            and registrada < (m.mes + interval '1 month') at time zone 'America/Lima'), 0)
        - coalesce((select sum(importe) from devoluciones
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
      where v.registrada >= v_anio
      group by coalesce(p.nombre, i.descripcion), i.tipo
      order by sum(i.cantidad) desc, sum(i.subtotal) desc, 1
      limit 10
    ),
    cpe as (
      select c.estado, count(*) as cantidad, coalesce(sum(v.total), 0) as importe
      from public.cpe_ventas_erp c join public.ventas_taller v on v.id = c.venta_id
      where c.ambiente = 'produccion' and c.fecha_emision >= (v_anio at time zone 'America/Lima')::date
      group by c.estado
    ),
    caja as (
      select coalesce(sum(r.efectivo_esperado), 0) as efectivo, count(*) as turnos
      from public.resumen_turnos_caja r where r.cerrada is null
    ),
    cobros_hoy as (
      select c.medio, sum(c.importe) as importe from public.ventas_taller_cobros c
      join public.ventas_taller v on v.id = c.venta_id
      where c.registrado >= v_hoy and v.anulada is null
        and (not v_ruc or exists (
          select 1 from public.cpe_ventas_erp e
          where e.venta_id = v.id and e.ambiente = 'produccion' and e.estado = 'aceptado'))
      group by c.medio
    )
    select jsonb_build_object(
      'vista', p_vista,
      'generado', now(),
      'regimen_tributario', (select regimen_tributario from public.empresa where legacy_id = 'config-empresa'),
      'ruc', (select ruc from public.empresa where legacy_id = 'config-empresa'),
      'ventas_anio', coalesce((select sum(total) from vigentes where registrada >= v_anio), 0)
        - coalesce((select sum(importe) from devoluciones where registrada >= v_anio), 0),
      'ventas_cantidad_anio', (select count(*) from vigentes where registrada >= v_anio),
      'ventas_totales_anio', coalesce((select sum(total) from ventas where registrada >= v_anio), 0),
      'ventas_fiscales_anio', coalesce((select sum(total) from ventas where fiscal and registrada >= v_anio), 0),
      'ventas_hoy', coalesce((select sum(total) from vigentes where registrada >= v_hoy), 0),
      'compras_anio', coalesce((select sum(total) from compras where recibida_en >= v_anio), 0),
      'compras_cantidad_anio', (select count(*) from compras where recibida_en >= v_anio),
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

revoke all on function public.actualizar_regimen_tributario(text), public.dashboard_erp(text)
  from public, anon, authenticated, service_role;
grant execute on function public.actualizar_regimen_tributario(text), public.dashboard_erp(text)
  to authenticated;
