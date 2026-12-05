-- PT-32.4 · Registro de Ventas y Registro de Compras por periodo (AAAA-MM).
--   · registro_ventas_erp: boletas y facturas emitidas en el ambiente de producción con fecha de
--     emisión en el periodo, y las notas de crédito del periodo como filas negativas que indican
--     el comprobante que modifican. Cada comprobante indica la nota de crédito que lo modifica.
--     Los totales suman solo lo aceptado por SUNAT; lo demás se lista con su estado.
--   · registro_compras_erp: órdenes recibidas en el periodo y no anuladas, con el proveedor, su RUC
--     y la referencia del comprobante del proveedor. El ERP no guarda el IGV de cada compra: la base
--     y el IGV se calculan con la tasa que ya usa el ERP sobre el total facturado y se marcan como
--     estimados hasta que el contador defina el registro de compras.
--   · Ambos informan el régimen que regía en el periodo (no el actual) y si aplica: con Nuevo RUS
--     estos registros no se llevan.
-- Pendiente: cuadrar con los comprobantes aceptados por el proveedor homologado (PT-14.1) y el
-- formato que indique el contador (PLE o SIRE).

create function privado.periodo_inicio(p_periodo text) returns date
language plpgsql immutable security definer set search_path = '' as $$
begin
  if coalesce(p_periodo, '') !~ '^(20[0-9]{2}|2100)-(0[1-9]|1[0-2])$' then
    raise exception 'Periodo inválido: usa el formato AAAA-MM' using errcode = '22023';
  end if;
  return to_date(p_periodo || '-01', 'YYYY-MM-DD');
end $$;
revoke all on function privado.periodo_inicio(text) from public, anon, authenticated, service_role;

create function public.registro_ventas_erp(p_periodo text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_inicio date;
  v_fin date;
  v_regimen text;
  v_filas jsonb;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  v_inicio := privado.periodo_inicio(p_periodo);
  v_fin := (v_inicio + interval '1 month')::date;
  v_regimen := privado.regimen_en(v_inicio);

  with filas as (
    select c.fecha_emision as fecha,
      case c.tipo when 'factura' then '01' else '03' end as tipo,
      c.serie, c.numero,
      case c.tipo when 'factura' then '6' else '1' end as tipo_documento,
      c.documento, c.receptor,
      v.subtotal as base, v.igv, v.total, c.estado,
      null::text as modifica,
      (select n.serie || '-' || n.numero from public.notas_credito_erp n
        where n.venta_id = c.venta_id and n.ambiente = 'produccion') as nota_credito,
      v.numero as venta, 1 as orden
    from public.cpe_ventas_erp c
    join public.ventas_taller v on v.id = c.venta_id
    where c.ambiente = 'produccion' and c.fecha_emision >= v_inicio and c.fecha_emision < v_fin
    union all
    select n.fecha_emision,
      '07', n.serie, n.numero,
      case c.tipo when 'factura' then '6' else '1' end,
      c.documento, c.receptor,
      -v.subtotal, -v.igv, -v.total, n.estado,
      case c.tipo when 'factura' then '01' else '03' end || ' ' || c.serie || '-' || c.numero,
      null,
      v.numero, 2
    from public.notas_credito_erp n
    join public.cpe_ventas_erp c on c.id = n.cpe_id
    join public.ventas_taller v on v.id = n.venta_id
    where n.ambiente = 'produccion' and n.fecha_emision >= v_inicio and n.fecha_emision < v_fin
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'fecha', fecha, 'tipo', tipo, 'serie', serie, 'numero', numero,
      'tipo_documento', tipo_documento, 'documento', documento, 'receptor', receptor,
      'base', base, 'igv', igv, 'total', total, 'estado', estado,
      'modifica', modifica, 'nota_credito', nota_credito, 'venta', venta
    ) order by fecha, orden, serie, numero), '[]'::jsonb)
  into v_filas from filas;

  return jsonb_build_object(
    'periodo', p_periodo,
    'regimen', v_regimen,
    'aplica', v_regimen is distinct from 'NRUS',
    'filas', v_filas,
    'cantidad', jsonb_array_length(v_filas),
    'base', coalesce((select sum((f->>'base')::numeric) from jsonb_array_elements(v_filas) f where f->>'estado' = 'aceptado'), 0),
    'igv', coalesce((select sum((f->>'igv')::numeric) from jsonb_array_elements(v_filas) f where f->>'estado' = 'aceptado'), 0),
    'total', coalesce((select sum((f->>'total')::numeric) from jsonb_array_elements(v_filas) f where f->>'estado' = 'aceptado'), 0),
    'no_aceptados', (select count(*) from jsonb_array_elements(v_filas) f where f->>'estado' <> 'aceptado')
  );
end $$;

create function public.registro_compras_erp(p_periodo text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_inicio date;
  v_regimen text;
  v_desde timestamptz;
  v_hasta timestamptz;
  v_filas jsonb;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  v_inicio := privado.periodo_inicio(p_periodo);
  v_desde := v_inicio::timestamp at time zone 'America/Lima';
  v_hasta := (v_inicio + interval '1 month')::timestamp at time zone 'America/Lima';
  v_regimen := privado.regimen_en(v_inicio);

  select coalesce(jsonb_agg(jsonb_build_object(
      'fecha', (c.recibida_en at time zone 'America/Lima')::date,
      'orden', c.numero,
      'referencia', c.referencia_proveedor,
      'vence', c.vence,
      'tipo_documento', case when p.ruc is not null then '6' end,
      'documento', p.ruc,
      'proveedor', c.proveedor_nombre,
      'base', round(c.total / 1.18, 2),
      'igv', c.total - round(c.total / 1.18, 2),
      'total', c.total
    ) order by c.recibida_en, c.numero), '[]'::jsonb)
  into v_filas
  from public.compras_erp c
  join public.proveedores_erp p on p.id = c.proveedor_id
  where c.recibida_en >= v_desde and c.recibida_en < v_hasta and c.anulada is null;

  return jsonb_build_object(
    'periodo', p_periodo,
    'regimen', v_regimen,
    'aplica', v_regimen is distinct from 'NRUS',
    'igv_estimado', true,
    'filas', v_filas,
    'cantidad', jsonb_array_length(v_filas),
    'base', coalesce((select sum((f->>'base')::numeric) from jsonb_array_elements(v_filas) f), 0),
    'igv', coalesce((select sum((f->>'igv')::numeric) from jsonb_array_elements(v_filas) f), 0),
    'total', coalesce((select sum((f->>'total')::numeric) from jsonb_array_elements(v_filas) f), 0),
    'sin_referencia', (select count(*) from jsonb_array_elements(v_filas) f where f->>'referencia' is null)
  );
end $$;

revoke all on function public.registro_ventas_erp(text), public.registro_compras_erp(text)
  from public, anon, authenticated, service_role;
grant execute on function public.registro_ventas_erp(text), public.registro_compras_erp(text)
  to authenticated;
