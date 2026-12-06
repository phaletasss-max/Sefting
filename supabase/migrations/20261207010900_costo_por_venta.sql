-- PT-07.1 · Costo por venta: cada línea guarda su costo (costos_venta_erp, PT-01.3) y la venta suma
-- el suyo. Usa los permisos de quien consulta: solo administración ve costos.
create view public.costo_ventas_erp with (security_invoker = true) as
select v.id as venta_id, v.numero, v.registrada, v.anulada, v.subtotal as venta_neta,
  coalesce(sum(c.costo_total), 0)::numeric(12,2) as costo_total,
  (v.subtotal - coalesce(sum(c.costo_total), 0))::numeric(12,2) as utilidad_bruta,
  count(*) filter (where c.id is not null and c.costo_unitario is null) = 0 as costo_completo
from public.ventas_taller v
join public.costos_venta_erp c on c.venta_id = v.id
group by v.id;

revoke all on public.costo_ventas_erp from public, anon, authenticated, service_role;
grant select on public.costo_ventas_erp to authenticated;
