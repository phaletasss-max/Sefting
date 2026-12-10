-- PT-08.3: conciliación por identidad de proveedor, solo lectura.
-- No se compensan deudas ni se generan pagos. Excluye compras aún no recibidas
-- y CxP manuales: no existe autorización para cruzarlas con créditos de compra.
create function public.conciliacion_creditos_proveedor_erp()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_resultado jsonb;
begin
  if auth.uid() is null or privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  with cuentas as (
    select c.proveedor_id,c.id,c.numero,c.vence,r.saldo,r.saldo_favor
    from public.resumen_cxp_erp r join public.compras_erp c on c.id=r.id
    where c.anulada is null and (r.saldo>0 or r.saldo_favor>0)
  ), grupos as (
    select c.proveedor_id,coalesce(p.nombre,'Proveedor') as proveedor,
      sum(c.saldo) as deuda,sum(c.saldo_favor) as credito,
      least(sum(c.saldo),sum(c.saldo_favor)) as posible,
      count(*) as cantidad
    from cuentas c join public.proveedores_erp p on p.id=c.proveedor_id
    group by c.proveedor_id,p.nombre having sum(c.saldo_favor)>0
  ), elegidos as (
    select * from grupos order by posible desc,proveedor,proveedor_id limit 100
  )
  select jsonb_build_object('cantidad',(select count(*) from grupos),
    'deuda',(select coalesce(sum(deuda),0) from grupos),
    'credito',(select coalesce(sum(credito),0) from grupos),
    'posible',(select coalesce(sum(posible),0) from grupos),
    'proveedores',coalesce((select jsonb_agg(jsonb_build_object(
      'id',g.proveedor_id,'proveedor',g.proveedor,'deuda',g.deuda,'credito',g.credito,
      'posible',g.posible,'cantidad',g.cantidad,
      'ordenes',coalesce((select jsonb_agg(to_jsonb(o) order by o.vence nulls last,o.numero,o.id)
        from (select c.id,c.numero,c.vence,c.saldo,c.saldo_favor from cuentas c
          where c.proveedor_id=g.proveedor_id order by c.vence nulls last,c.numero,c.id limit 50) o),'[]'::jsonb)
    ) order by g.posible desc,g.proveedor,g.proveedor_id) from elegidos g),'[]'::jsonb))
    into v_resultado;
  return v_resultado;
end $$;
revoke all on function public.conciliacion_creditos_proveedor_erp() from public,anon,authenticated,service_role;
grant execute on function public.conciliacion_creditos_proveedor_erp() to authenticated;
