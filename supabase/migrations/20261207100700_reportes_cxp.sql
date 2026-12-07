-- PT-13.3: consolidación de cuentas por pagar actuales, compras y obligaciones manuales.
create function public.reporte_cxp_erp(p_estado text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_hoy date := (now() at time zone 'America/Lima')::date;
  v_reporte jsonb;
begin
  if auth.uid() is null or coalesce(privado.rol_sistema(),'') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_estado is null or p_estado not in ('pendientes','todas') then
    raise exception 'Estado inválido' using errcode = '22023';
  end if;
  with base as (
    select 'compra'::text as origen, c.id, 'OC-' || c.numero as referencia,
      c.proveedor_nombre as acreedor, coalesce(c.referencia_proveedor,'') as concepto,
      (c.recibida_en at time zone 'America/Lima')::date as fecha, c.vence,
      c.total, c.pagado, c.saldo
    from public.resumen_cxp_erp c
    union all
    select 'manual', c.id, 'CP-' || c.numero, c.acreedor, c.concepto,
      c.emitida, c.vence, c.total, c.pagado, c.saldo
    from public.resumen_cxp_manual_erp c
  ), filtradas as (
    select * from base b where p_estado='todas' or b.saldo>0
  )
  select jsonb_build_object(
    'estado',p_estado,'corte',v_hoy,
    'cantidad',(select count(*) from filtradas),
    'saldo_total',coalesce((select sum(saldo) from filtradas),0),
    'saldo_compras',coalesce((select sum(saldo) from filtradas where origen='compra'),0),
    'saldo_manual',coalesce((select sum(saldo) from filtradas where origen='manual'),0),
    'saldo_vencido',coalesce((select sum(saldo) from filtradas where vence<v_hoy and saldo>0),0),
    'filas',coalesce((select jsonb_agg(to_jsonb(f) order by f.vence nulls last,f.origen,f.id)
      from (select * from filtradas order by vence nulls last,origen,id limit 1000) f),'[]'::jsonb)
  ) into v_reporte;
  return v_reporte;
end $$;
revoke all on function public.reporte_cxp_erp(text) from public, anon, authenticated, service_role;
grant execute on function public.reporte_cxp_erp(text) to authenticated;
