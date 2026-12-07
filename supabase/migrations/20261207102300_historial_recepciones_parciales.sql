-- PT-08.2: recepciones parciales visibles, una consulta para almacén, sin costos.
create or replace function public.compras_por_recibir_erp() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  perform privado.exigir_permiso('compra.recibir');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id, 'numero', c.numero, 'proveedor', c.proveedor_nombre, 'creada', c.creada_en,
      'lineas', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id',l.id,'producto',l.producto,'nombre',l.producto_nombre,'almacen',l.almacen,
          'cantidad',l.cantidad,'pedida',l.cantidad,'recibida',x.recibida,'pendiente',l.cantidad-x.recibida
        ) order by l.orden)
        from public.lineas_compra_erp l
        cross join lateral (select coalesce(sum(r.cantidad),0) as recibida
          from privado.recepcion_lineas_erp r where r.linea_id=l.id) x
        where l.compra_id=c.id
      ),'[]'::jsonb)
    ) order by c.creada_en,c.numero)
    from (select * from public.compras_erp
      where aprobacion='aprobada' and recibida_en is null and anulada is null
      order by creada_en,numero limit 100) c
  ),'[]'::jsonb);
end $$;

create function public.historial_recepciones_compra_erp(p_compra uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v_compra public.compras_erp;
begin
  perform privado.exigir_permiso('compra.recibir');
  select * into v_compra from public.compras_erp where id=p_compra;
  if not found or v_compra.aprobacion<>'aprobada' or v_compra.anulada is not null then
    raise exception 'Orden no disponible' using errcode='22023';
  end if;
  return jsonb_build_object('cantidad',(select count(*) from privado.recepciones_compra_erp where compra_id=p_compra),
    'recepciones',coalesce((
      select jsonb_agg(jsonb_build_object('id',r.id,'fecha',r.registrada,'operador',coalesce(p.nombre,''),
        'referencia',r.referencia,'completa',r.completa,'lineas',coalesce((
          select jsonb_agg(jsonb_build_object('id',l.id,'nombre',l.producto_nombre,'almacen',l.almacen,'cantidad',d.cantidad)
            order by l.orden)
          from privado.recepcion_lineas_erp d join public.lineas_compra_erp l on l.id=d.linea_id where d.recepcion_id=r.id
        ),'[]'::jsonb)) order by r.registrada desc,r.id desc)
      from (select * from privado.recepciones_compra_erp where compra_id=p_compra order by registrada desc,id desc limit 100) r
      left join public.perfiles p on p.id=r.operador_id
    ),'[]'::jsonb));
end $$;
revoke all on function public.historial_recepciones_compra_erp(uuid) from public,anon,authenticated,service_role;
grant execute on function public.historial_recepciones_compra_erp(uuid) to authenticated;
