-- PT-13.1 · Filtro Demo/RUC en los listados de ventas.
--
-- Mismo criterio que dashboard_erp / dashboard_anio: una venta es «RUC» (fiscal) cuando
-- tiene comprobante aceptado por SUNAT en ambiente de producción y no tiene una nota de
-- crédito aceptada en producción. «Demo» = todas las ventas.
--
-- Los comprobantes solo los leen admin y caja (RLS de cpe_ventas_erp), pero el vendedor
-- también lista ventas: por eso la vista usa los derechos de su dueño (como
-- empresa_publica) y repite en su WHERE la regla de lectura de ventas_taller
-- (admin, vendedor y caja). Solo expone si la venta es fiscal, no los datos del comprobante.

create view public.ventas_demo_ruc_erp with (security_barrier = true) as
select v.id, v.numero, v.cliente, v.documento, v.placa, v.visita_id, v.registrada,
  v.subtotal, v.igv, v.total,
  case when v.anulada is null then v.total - c.cobrado else 0 end as saldo,
  v.anulada,
  exists (
    select 1 from public.cpe_ventas_erp e
    where e.venta_id = v.id and e.ambiente = 'produccion' and e.estado = 'aceptado'
  ) and not exists (
    select 1 from public.notas_credito_erp n
    where n.venta_id = v.id and n.ambiente = 'produccion' and n.estado = 'aceptado'
  ) as fiscal
from public.ventas_taller v
cross join lateral (
  select coalesce(sum(k.importe), 0) as cobrado
  from public.ventas_taller_cobros k where k.venta_id = v.id
) c
where (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja');

revoke all on public.ventas_demo_ruc_erp from public, anon, authenticated, service_role;
grant select on public.ventas_demo_ruc_erp to authenticated;
