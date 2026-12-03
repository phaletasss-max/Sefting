alter table public.ventas_taller
  alter column cotizacion_id drop not null,
  alter column visita_id drop not null,
  alter column placa drop not null,
  add column cliente_mostrador_id uuid references public.clientes(id),
  add column solicitud_mostrador jsonb,
  add column anulada timestamptz,
  add column anulada_por uuid references public.perfiles(id),
  add column motivo_anulacion text,
  add constraint ventas_taller_origen check (
    (visita_id is not null and cotizacion_id is not null and placa is not null
      and solicitud_mostrador is null and cliente_mostrador_id is null and anulada is null)
    or (visita_id is null and cotizacion_id is null and placa is null and solicitud_mostrador is not null)
  ),
  add constraint ventas_taller_anulacion check (
    (anulada is null and anulada_por is null and motivo_anulacion is null)
    or (anulada is not null and anulada_por is not null and motivo_anulacion is not null
      and length(btrim(motivo_anulacion)) between 3 and 240)
  );

alter table public.ventas_taller_items
  add column producto_id text references public.productos(legacy_id),
  add column almacen text,
  add column precio_con_igv numeric(12,2),
  add constraint ventas_taller_items_mostrador check (
    (producto_id is null and almacen is null and precio_con_igv is null)
    or (tipo = 'repuesto' and producto_id is not null and almacen is not null
      and precio_con_igv is not null and precio_con_igv > 0)
  ),
  drop column subtotal;

alter table public.ventas_taller_items add column subtotal numeric(12,2)
  generated always as (
    case when precio_con_igv is null then round(cantidad * precio_unitario, 2)
      else round(round(cantidad * precio_con_igv, 2) / 1.18, 2) end
  ) stored;

create trigger auditoria_ventas_taller_anular after update of anulada on public.ventas_taller
  for each row execute function privado.registrar_auditoria();

create or replace view public.resumen_ventas_taller with (security_invoker = true) as
select v.id, v.numero, v.cotizacion_id, v.visita_id, v.cliente, v.documento, v.placa,
  v.subtotal, v.igv, v.total, v.registrada, v.registrada_por,
  c.cobrado, case when v.anulada is null then v.total - c.cobrado else 0 end as saldo,
  v.anulada, v.motivo_anulacion
from public.ventas_taller v
cross join lateral (
  select coalesce(sum(importe), 0) as cobrado
  from public.ventas_taller_cobros where venta_id = v.id
) c;

create function public.buscar_productos_mostrador(p_termino text)
returns table(producto_id text, nombre text, unidad text, almacen text, existencia numeric, precio numeric)
language sql stable security definer set search_path = '' as $$
  select s.producto_id, s.nombre, s.unidad, s.almacen, s.existencia, s.precio
  from privado.buscar_stock_erp(p_termino, true) s
  where (select privado.rol_sistema()) in ('admin','vendedor');
$$;

create function public.crear_venta_mostrador(p_id uuid, p_cliente uuid, p_items jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_venta public.ventas_taller;
  v_cliente public.clientes;
  v_item jsonb;
  v_producto public.productos;
  v_lineas jsonb := '[]'::jsonb;
  v_precio numeric;
  v_cantidad numeric;
  v_total_linea numeric;
  v_subtotal numeric := 0;
  v_total numeric := 0;
  v_posicion int := 0;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Venta inválida' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) not between 1 and 20 then
    raise exception 'Registra entre 1 y 20 líneas' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('venta-mostrador:' || p_id::text, 0));
  select * into v_venta from public.ventas_taller where id = p_id;
  if found then
    if v_venta.registrada_por = auth.uid() and v_venta.cliente_mostrador_id is not distinct from p_cliente
      and v_venta.solicitud_mostrador = p_items then return v_venta.id; end if;
    raise exception 'El identificador ya corresponde a otra venta' using errcode = '22023';
  end if;

  if p_cliente is not null then
    select * into v_cliente from public.clientes where id = p_cliente and activo;
    if not found then raise exception 'Cliente no disponible' using errcode = '22023'; end if;
  end if;

  for v_item in select value from jsonb_array_elements(p_items)
    order by (value->>'producto') collate "C", (value->>'almacen') collate "C" loop
    if coalesce(length(v_item->>'producto'), 0) not between 1 and 150
      or coalesce(length(v_item->>'almacen'), 0) not between 1 and 150
      or coalesce(v_item->>'cantidad', '') !~ '^[0-9]{1,3}(\.[0-9]{1,3})?$'
      or coalesce(v_item->>'precio', '') !~ '^[0-9]{1,6}(\.[0-9]{1,2})?$' then
      raise exception 'Producto, almacén o cantidad inválidos' using errcode = '22023';
    end if;
    v_cantidad := (v_item->>'cantidad')::numeric;
    if v_cantidad <= 0 then raise exception 'Cantidad inválida' using errcode = '22023'; end if;
    perform privado.mover_stock_erp(v_item->>'producto', v_item->>'almacen', -v_cantidad, 'venta', p_id);
    select * into v_producto from public.productos
    where legacy_id = v_item->>'producto' and activo and tipo = 'almacenable';
    v_precio := round(v_producto.precio_minorista, 2);
    if v_precio is null or v_precio not between 0.01 and 999999.99
      or v_precio <> (v_item->>'precio')::numeric then
      raise exception 'El producto no está disponible con el precio mostrado' using errcode = '22023';
    end if;
    v_total_linea := round(v_cantidad * v_precio, 2);
    if v_total_linea <= 0 then raise exception 'La línea debe tener un importe positivo' using errcode = '22023'; end if;
    v_total := v_total + v_total_linea;
    v_subtotal := v_subtotal + round(v_total_linea / 1.18, 2);
    v_lineas := v_lineas || jsonb_build_array(jsonb_build_object(
      'producto', v_producto.legacy_id, 'almacen', v_item->>'almacen',
      'nombre', left(btrim(v_producto.nombre), 1000), 'cantidad', v_cantidad, 'precio', v_precio
    ));
  end loop;

  if v_total > 9999999999.99 then raise exception 'Importe total fuera de rango' using errcode = '22023'; end if;
  insert into public.ventas_taller (id, cliente, documento, subtotal, igv, registrada_por, cliente_mostrador_id, solicitud_mostrador)
  values (p_id, coalesce(v_cliente.nombre, 'Cliente de mostrador'), v_cliente.documento,
    v_subtotal, v_total - v_subtotal, auth.uid(), p_cliente, p_items);
  for v_item in select value from jsonb_array_elements(v_lineas) loop
    v_posicion := v_posicion + 1;
    v_cantidad := (v_item->>'cantidad')::numeric;
    v_precio := (v_item->>'precio')::numeric;
    insert into public.ventas_taller_items (
      venta_id, orden, tipo, descripcion, cantidad, precio_unitario, producto_id, almacen, precio_con_igv
    ) values (
      p_id, v_posicion, 'repuesto', v_item->>'nombre', v_cantidad, round(v_precio / 1.18, 2),
      v_item->>'producto', v_item->>'almacen', v_precio
    );
  end loop;
  return p_id;
end $$;

create function public.anular_venta_mostrador(p_venta uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_venta public.ventas_taller;
  v_linea public.ventas_taller_items;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(length(btrim(p_motivo)), 0) not between 3 and 240 then
    raise exception 'Motivo de anulación inválido' using errcode = '22023';
  end if;
  select * into strict v_venta from public.ventas_taller where id = p_venta for update;
  if v_venta.solicitud_mostrador is null then
    raise exception 'La venta debe ser de mostrador' using errcode = '22023';
  end if;
  if v_venta.anulada is not null then return; end if;
  if exists(select 1 from public.ventas_taller_cobros where venta_id = p_venta) then
    raise exception 'La venta tiene cobros registrados' using errcode = '22023';
  end if;
  for v_linea in select * from public.ventas_taller_items where venta_id = p_venta
    order by producto_id collate "C", almacen collate "C" loop
    perform privado.mover_stock_erp(v_linea.producto_id, v_linea.almacen, v_linea.cantidad, 'devolucion', p_venta);
  end loop;
  update public.ventas_taller set anulada = now(), anulada_por = auth.uid(), motivo_anulacion = btrim(p_motivo)
  where id = p_venta;
end $$;

create function privado.impedir_cobro_venta_anulada() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists(select 1 from public.ventas_taller where id = new.venta_id and anulada is not null) then
    raise exception 'La venta está anulada' using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function privado.impedir_cobro_venta_anulada() from public, anon, authenticated, service_role;
create trigger impedir_cobro_venta_anulada before insert on public.ventas_taller_cobros
  for each row execute function privado.impedir_cobro_venta_anulada();

create or replace function public.indicadores_ventas_taller() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_mes timestamp := date_trunc('month', now() at time zone 'America/Lima');
  v_desde timestamptz := v_mes at time zone 'America/Lima';
  v_hasta timestamptz := (v_mes + interval '1 month') at time zone 'America/Lima';
  v_anterior timestamptz := (v_mes - interval '1 month') at time zone 'America/Lima';
  v_anio timestamptz := date_trunc('year', v_mes) at time zone 'America/Lima';
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','vendedor','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return (select jsonb_build_object(
    'ventas_mes', coalesce(sum(v.total) filter (where v.registrada >= v_desde and v.registrada < v_hasta), 0)
      - coalesce(sum(v.total) filter (where v.anulada >= v_desde and v.anulada < v_hasta), 0),
    'ventas_mes_anterior', coalesce(sum(v.total) filter (where v.registrada >= v_anterior and v.registrada < v_desde), 0)
      - coalesce(sum(v.total) filter (where v.anulada >= v_anterior and v.anulada < v_desde), 0),
    'ventas_anio', coalesce(sum(v.total) filter (where v.registrada >= v_anio and v.registrada < v_hasta), 0)
      - coalesce(sum(v.total) filter (where v.anulada >= v_anio and v.anulada < v_hasta), 0),
    'cobros_mes', (select coalesce(sum(importe), 0) from public.ventas_taller_cobros where registrado >= v_desde and registrado < v_hasta),
    'saldo_pendiente', coalesce(sum(v.total) filter (where v.anulada is null), 0)
      - (select coalesce(sum(importe), 0) from public.ventas_taller_cobros)
  ) from public.ventas_taller v);
end $$;

revoke all on function public.buscar_productos_mostrador(text), public.crear_venta_mostrador(uuid,uuid,jsonb),
  public.anular_venta_mostrador(uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.buscar_productos_mostrador(text), public.crear_venta_mostrador(uuid,uuid,jsonb),
  public.anular_venta_mostrador(uuid,text) to authenticated;
