alter table public.ventas_taller_items
  drop constraint ventas_taller_items_mostrador,
  add constraint ventas_taller_items_origen_repuesto check (
    (producto_id is null and almacen is null and precio_con_igv is null)
    or (tipo = 'repuesto' and producto_id is not null and almacen is not null
      and (precio_con_igv is null or precio_con_igv > 0))
  );

create or replace function public.crear_venta_taller(p_visita uuid, p_items jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_visita public.visitas;
  v_cotizacion public.cotizaciones;
  v_venta uuid;
  v_item jsonb;
  v_posicion bigint;
  v_subtotal numeric;
  v_producto text;
  v_almacen text;
  v_salida record;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;

  select * into strict v_visita from public.visitas where id = p_visita for update;
  select id into v_venta from public.ventas_taller where visita_id = p_visita;
  if found then return v_venta; end if;

  if v_visita.estado not in ('aprobado','en_proceso','listo','entregado') then
    raise exception 'La cotización requiere aprobación' using errcode = '22023';
  end if;
  select * into strict v_cotizacion from public.cotizaciones where visita_id = p_visita for share;
  if v_cotizacion.subtotal <= 0 then
    raise exception 'La cotización requiere un importe positivo' using errcode = '22023';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Detalle de venta inválido' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) not between 1 and 20 then
    raise exception 'Registra entre 1 y 20 líneas' using errcode = '22023';
  end if;

  insert into public.ventas_taller (cotizacion_id, visita_id, cliente, documento, placa, subtotal, igv, registrada_por)
  select v_cotizacion.id, p_visita, c.nombre, c.documento, v.placa, v_cotizacion.subtotal, v_cotizacion.igv, auth.uid()
  from public.vehiculos v join public.clientes c on c.id = v.cliente_id
  where v.id = v_visita.vehiculo_id and c.id = v_visita.cliente_id
  returning id into strict v_venta;

  for v_item, v_posicion in select value, ordinality from jsonb_array_elements(p_items) with ordinality loop
    if coalesce(v_item->>'tipo', '') not in ('servicio','repuesto')
      or coalesce(length(btrim(v_item->>'descripcion')), 0) not between 2 and 1000
      or coalesce(v_item->>'cantidad', '') !~ '^[0-9]{1,5}(\.[0-9]{1,3})?$'
      or coalesce(v_item->>'precio', '') !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$' then
      raise exception 'Detalle de venta inválido' using errcode = '22023';
    end if;
    if (v_item->>'cantidad')::numeric <= 0 then
      raise exception 'Cantidad de venta inválida' using errcode = '22023';
    end if;

    v_producto := nullif(v_item->>'producto_id', '');
    v_almacen := nullif(v_item->>'almacen', '');
    if (v_producto is null) <> (v_almacen is null)
      or coalesce(jsonb_typeof(v_item->'producto_id'), 'null') not in ('string','null')
      or coalesce(jsonb_typeof(v_item->'almacen'), 'null') not in ('string','null')
      or (v_producto is not null and (v_item->>'tipo' <> 'repuesto'
        or length(v_producto) > 150 or length(v_almacen) > 150)) then
      raise exception 'El repuesto requiere producto y almacén válidos' using errcode = '22023';
    end if;
    if v_producto is not null and not exists (
      select 1 from public.productos where legacy_id = v_producto
    ) then
      raise exception 'Repuesto almacenable no disponible' using errcode = '22023';
    end if;

    insert into public.ventas_taller_items (venta_id, orden, tipo, descripcion, cantidad, precio_unitario, producto_id, almacen)
    values (v_venta, v_posicion::int, v_item->>'tipo', btrim(v_item->>'descripcion'),
      (v_item->>'cantidad')::numeric, (v_item->>'precio')::numeric, v_producto, v_almacen);
  end loop;

  select sum(subtotal) into v_subtotal from public.ventas_taller_items where venta_id = v_venta;
  if v_subtotal <> v_cotizacion.subtotal then
    raise exception 'El detalle debe sumar el subtotal aprobado' using errcode = '22023';
  end if;

  for v_salida in
    select producto_id, almacen, sum(cantidad) as cantidad
    from public.ventas_taller_items where venta_id = v_venta and producto_id is not null
    group by producto_id, almacen
    order by producto_id collate "C", almacen collate "C"
  loop
    perform privado.mover_stock_erp(v_salida.producto_id, v_salida.almacen, -v_salida.cantidad, 'venta', v_venta);
  end loop;

  return v_venta;
end $$;
