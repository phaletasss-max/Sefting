-- PT-14.4 y PT-14.2: la consulta automática del servidor también sigue las comunicaciones de
-- baja que quedaron pendientes en el proveedor. Solo consulta: nunca vuelve a enviar una baja.
-- Mismas reglas que pendientes_fiscales_servicio: PSE conocido, mismo ambiente, estados no
-- terminales, enfriamiento de 5 minutos y como máximo 3 por ejecución.
create function public.bajas_pendientes_servicio(p_ambiente text)
returns table(id uuid, tipo text, serie text, numero integer, fecha_emision date, actualizada timestamptz)
language sql stable security definer set search_path = '' as $$
  select b.id, c.tipo, c.serie, c.numero, c.fecha_emision, b.actualizada
  from public.bajas_cpe_erp b
  join public.cpe_ventas_erp c on c.id = b.cpe_id
  where p_ambiente in ('pruebas','produccion') and b.ambiente = p_ambiente and b.proveedor = 'pse'
    and b.estado in ('enviando','pendiente','incierto')
    and b.actualizada <= now() - interval '5 minutes'
  order by b.actualizada, b.id
  limit 3;
$$;
revoke all on function public.bajas_pendientes_servicio(text) from public, anon, authenticated, service_role;
grant execute on function public.bajas_pendientes_servicio(text) to service_role;
