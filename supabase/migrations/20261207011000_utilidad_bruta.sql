-- PT-07.2 · Utilidad bruta por mes: ventas netas (sin IGV) − costo de ventas (costo de salida de
-- los repuestos, PT-01.3). Los servicios sin repuestos cuestan 0 hasta PT-22. Mismo periodo y vistas
-- que dashboard_erp (año en curso: últimos 12 meses; vista RUC: solo ventas aceptadas por SUNAT sin
-- nota de crédito). Va en una función propia para no reescribir dashboard_erp. Solo administración.
create function public.utilidad_bruta_erp(p_vista text, p_anio integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_ahora timestamp := now() at time zone 'America/Lima';
  v_actual integer := extract(year from v_ahora)::integer;
  v_mes_final timestamp;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_vista, '') not in ('demo', 'ruc') or p_anio is null or p_anio not between 2000 and v_actual then
    raise exception 'Vista o año inválido' using errcode = '22023';
  end if;
  v_mes_final := case when p_anio = v_actual then date_trunc('month', v_ahora)
    else make_timestamp(p_anio, 12, 1, 0, 0, 0) end;

  return (
    with ventas as (
      select v.id, v.subtotal, v.registrada
      from public.ventas_taller v
      where v.anulada is null and (p_vista = 'demo' or (
        exists (select 1 from public.cpe_ventas_erp c
          where c.venta_id = v.id and c.ambiente = 'produccion' and c.estado = 'aceptado')
        and not exists (select 1 from public.notas_credito_erp n
          where n.venta_id = v.id and n.ambiente = 'produccion' and n.estado = 'aceptado')))
    ),
    meses as (
      select generate_series(v_mes_final - interval '11 months', v_mes_final, interval '1 month') as mes
    ),
    serie as (
      select to_char(m.mes, 'YYYY-MM') as mes,
        coalesce(sum(v.subtotal), 0) as ventas_netas,
        coalesce(sum((select sum(c.costo_total) from public.costos_venta_erp c where c.venta_id = v.id)), 0) as costo_ventas,
        coalesce(sum((select count(*) from public.costos_venta_erp c
          where c.venta_id = v.id and c.costo_unitario is null)), 0) as lineas_sin_costo
      from meses m
      left join ventas v on v.registrada >= m.mes at time zone 'America/Lima'
        and v.registrada < (m.mes + interval '1 month') at time zone 'America/Lima'
      group by m.mes
    )
    select jsonb_build_object(
      'vista', p_vista,
      'anio', p_anio,
      'meses', coalesce((select jsonb_agg(jsonb_build_object(
        'mes', mes, 'ventas_netas', ventas_netas, 'costo_ventas', costo_ventas,
        'utilidad_bruta', ventas_netas - costo_ventas,
        'margen', case when ventas_netas > 0 then round((ventas_netas - costo_ventas) * 100 / ventas_netas, 1) end,
        'lineas_sin_costo', lineas_sin_costo) order by mes) from serie), '[]'::jsonb)
    )
  );
end $$;

revoke all on function public.utilidad_bruta_erp(text, integer) from public, anon, authenticated, service_role;
grant execute on function public.utilidad_bruta_erp(text, integer) to authenticated;
