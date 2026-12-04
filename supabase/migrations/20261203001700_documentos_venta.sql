-- Datos para imprimir los documentos de una venta (nota de venta interna, boleta y factura).
-- Reúne en una sola lectura la venta, sus partidas, cobros, el emisor y, si existe, el CPE.
-- El CPE solo se devuelve a administración y caja, igual que su política de lectura.

create function public.documento_venta_erp(p_venta uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_rol text := privado.rol_sistema();
  v_venta public.ventas_taller;
begin
  if coalesce(v_rol, '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_venta from public.ventas_taller where id = p_venta;
  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'venta', jsonb_build_object(
      'id', v_venta.id,
      'numero', v_venta.numero,
      'cliente', v_venta.cliente,
      'documento', v_venta.documento,
      'placa', v_venta.placa,
      'subtotal', v_venta.subtotal,
      'igv', v_venta.igv,
      'total', v_venta.total,
      'registrada', v_venta.registrada,
      'anulada', v_venta.anulada,
      'telefono', (select c.telefono from public.clientes c where c.id = v_venta.cliente_mostrador_id),
      'atendido_por', (select p.nombre from public.perfiles p where p.id = v_venta.registrada_por)
    ),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'orden', i.orden, 'tipo', i.tipo, 'descripcion', i.descripcion,
        'cantidad', i.cantidad, 'subtotal', i.subtotal,
        'unidad', (select p.unidad from public.productos p where p.legacy_id = i.producto_id)
      ) order by i.orden)
      from public.ventas_taller_items i where i.venta_id = v_venta.id
    ), '[]'::jsonb),
    'cobros', coalesce((
      select jsonb_agg(jsonb_build_object('importe', c.importe, 'medio', c.medio) order by c.registrado)
      from public.ventas_taller_cobros c where c.venta_id = v_venta.id
    ), '[]'::jsonb),
    'devuelto', coalesce((
      select d.importe from public.devoluciones_mostrador d where d.venta_id = v_venta.id
    ), 0),
    'emisor', (
      select jsonb_build_object('nombre', e.nombre, 'nombre_comercial', e.nombre_comercial, 'ruc', e.ruc,
        'direccion', concat_ws(', ', nullif(e.direccion, ''), nullif(e.ciudad, '')),
        'telefono', e.telefono, 'correo', e.email)
      from public.empresa e where e.legacy_id = 'config-empresa'
    ),
    'cpe', case when v_rol in ('admin', 'caja') then (
      select jsonb_build_object('tipo', c.tipo, 'serie', c.serie, 'numero', c.numero, 'estado', c.estado,
        'ambiente', c.ambiente, 'receptor', c.receptor, 'documento', c.documento, 'direccion', c.direccion,
        'fecha_emision', c.fecha_emision, 'pdf', c.pdf)
      from public.cpe_ventas_erp c where c.venta_id = v_venta.id
    ) end
  );
end $$;

revoke all on function public.documento_venta_erp(uuid) from public, anon, authenticated, service_role;
grant execute on function public.documento_venta_erp(uuid) to authenticated;
