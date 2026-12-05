-- PT-32.3 · Alertas de topes del régimen.
-- topes_regimen_erp(vista) compara lo acumulado del mes y del año en curso (hora de Lima) con los
-- topes confirmados por el contador en parametros_tributarios para el régimen vigente:
--   · ingresos: base sin IGV de las ventas vigentes (vista demo: todas; vista ruc: solo las que
--     tienen comprobante aceptado en producción y sin nota de crédito aceptada, igual que el
--     dashboard);
--   · compras: total de las órdenes recibidas y no anuladas.
-- El nivel es «aviso» desde el 80 % del tope y «alerta» desde el 100 %. Ningún tope se escribe aquí:
-- sin parámetros confirmados la función lo informa y no marca nada.

create function public.topes_regimen_erp(p_vista text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_ahora timestamp := now() at time zone 'America/Lima';
  v_anio integer := extract(year from v_ahora)::integer;
  v_desde_anio timestamptz := date_trunc('year', v_ahora) at time zone 'America/Lima';
  v_desde_mes timestamptz := date_trunc('month', v_ahora) at time zone 'America/Lima';
  v_regimen text;
  v_ruc boolean := p_vista = 'ruc';
  v_acumulados jsonb;
  v_topes jsonb;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_vista, '') not in ('demo', 'ruc') then
    raise exception 'Vista inválida' using errcode = '22023';
  end if;
  v_regimen := privado.regimen_vigente();

  with ventas as (
    select v.subtotal, v.registrada
    from public.ventas_taller v
    where v.anulada is null and v.registrada >= v_desde_anio
      and (not v_ruc or (
        exists (select 1 from public.cpe_ventas_erp c
          where c.venta_id = v.id and c.ambiente = 'produccion' and c.estado = 'aceptado')
        and not exists (select 1 from public.notas_credito_erp n
          where n.venta_id = v.id and n.ambiente = 'produccion' and n.estado = 'aceptado')))
  ),
  compras as (
    select c.total, c.recibida_en from public.compras_erp c
    where c.recibida_en >= v_desde_anio and c.anulada is null
  )
  select jsonb_build_object(
    'ingresos_mes', coalesce((select sum(subtotal) from ventas where registrada >= v_desde_mes), 0),
    'ingresos_anio', coalesce((select sum(subtotal) from ventas), 0),
    'compras_mes', coalesce((select sum(total) from compras where recibida_en >= v_desde_mes), 0),
    'compras_anio', coalesce((select sum(total) from compras), 0)
  ) into v_acumulados;

  select coalesce(jsonb_agg(jsonb_build_object(
      'clave', t.clave,
      'tope', t.tope,
      'acumulado', t.acumulado,
      'porcentaje', round(t.acumulado * 100 / t.tope, 1),
      'falta', greatest(t.tope - t.acumulado, 0),
      'nivel', case when t.acumulado >= t.tope then 'alerta'
        when t.acumulado >= t.tope * 0.8 then 'aviso' else 'normal' end
    ) order by t.orden), '[]'::jsonb)
  into v_topes
  from (
    select k.clave, k.orden, privado.parametro_tributario(v_anio, v_regimen, k.clave) as tope,
      (v_acumulados->>k.acumulado)::numeric as acumulado
    from (values
      ('tope_ingresos_mes', 1, 'ingresos_mes'),
      ('tope_ingresos_anio', 2, 'ingresos_anio'),
      ('tope_compras_mes', 3, 'compras_mes'),
      ('tope_compras_anio', 4, 'compras_anio')
    ) as k(clave, orden, acumulado)
  ) t
  where v_regimen is not null and t.tope > 0;

  return v_acumulados || jsonb_build_object(
    'vista', p_vista,
    'anio', v_anio,
    'mes', to_char(v_ahora, 'YYYY-MM'),
    'regimen', v_regimen,
    'topes', v_topes,
    'pendientes_confirmar', (
      select count(*) from public.parametros_tributarios p
      where p.anio = v_anio and p.reemplazado is null and p.confirmado is null
        and (p.regimen is null or p.regimen = v_regimen)
    )
  );
end $$;

revoke all on function public.topes_regimen_erp(text) from public, anon, authenticated, service_role;
grant execute on function public.topes_regimen_erp(text) to authenticated;
