-- PT-14.4: consulta exclusiva del servidor, sin emitir ni reservar correlativos.
-- Solo PSE conocido, mismo ambiente, documentos no terminales y enfriamiento de 5 minutos.
create function public.pendientes_fiscales_servicio(p_ambiente text)
returns table(id uuid,tipo text,serie text,numero integer,fecha_emision date,actualizada timestamptz)
language sql stable security definer set search_path='' as $$
  select q.id,q.tipo,q.serie,q.numero,q.fecha_emision,q.actualizada
  from (
    select c.id,c.tipo,c.serie,c.numero,c.fecha_emision,c.actualizada
    from public.cpe_ventas_erp c
    where c.ambiente=p_ambiente and c.proveedor='pse' and c.estado in ('enviando','pendiente','incierto')
    union all
    select n.id,'nota_credito'::text,n.serie,n.numero,n.fecha_emision,n.actualizada
    from public.notas_credito_erp n
    where n.ambiente=p_ambiente and n.proveedor='pse' and n.estado in ('enviando','pendiente','incierto')
  ) q
  where p_ambiente in ('pruebas','produccion') and q.actualizada <= now()-interval '5 minutes'
  order by q.actualizada,q.id limit 3;
$$;
revoke all on function public.pendientes_fiscales_servicio(text) from public,anon,authenticated,service_role;
grant execute on function public.pendientes_fiscales_servicio(text) to service_role;
