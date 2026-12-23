-- PT-33.4 · El Registro de Ventas incluye las notas de crédito parciales (20261218130000), que ya
-- restaba Declaración: sin ellas los dos reportes no cuadraban. Mantiene permisos y formato.

create or replace function public.registro_ventas_erp(p_periodo text) returns jsonb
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
      (select string_agg(x.nota, ', ' order by x.nota) from (
        select n.serie || '-' || n.numero as nota from public.notas_credito_erp n
        where n.venta_id = c.venta_id and n.ambiente = 'produccion'
        union all
        select p.serie || '-' || p.numero from public.notas_credito_parciales_erp p
        where p.cpe_id = c.id and p.ambiente = 'produccion' and p.estado <> 'rechazado') x) as nota_credito,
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
    union all
    select p.fecha_emision,
      '07', p.serie, p.numero,
      case c.tipo when 'factura' then '6' else '1' end,
      c.documento, c.receptor,
      -p.base, -p.igv, -p.total, p.estado,
      case c.tipo when 'factura' then '01' else '03' end || ' ' || c.serie || '-' || c.numero,
      null,
      v.numero, 2
    from public.notas_credito_parciales_erp p
    join public.cpe_ventas_erp c on c.id = p.cpe_id
    join public.ventas_taller v on v.id = p.venta_id
    where p.ambiente = 'produccion' and p.fecha_emision >= v_inicio and p.fecha_emision < v_fin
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
