-- PT-09.1 · Ventas de mostrador suspendidas, guardadas en la base.
--   · Suspender guarda el cliente y las líneas (producto, almacén, cantidad y el precio de ese
--     momento) sin crear venta, sin mover stock y sin tocar la caja.
--   · Solo quien la creó o un admin la ve, la retoma o la anula (con motivo; nada se borra).
--   · Volver a suspender una venta retomada crea una versión nueva de sus líneas; las anteriores
--     quedan de consulta.
--   · Al confirmar, la venta se registra con crear_venta_mostrador usando el mismo identificador
--     de la suspendida: esa función ya revalida cliente, precio y existencia y es idempotente, así
--     que la suspendida queda vinculada a una única venta. Un disparador después de insertar la
--     venta la marca como convertida; no se reemplaza ninguna función de venta existente.

create table public.ventas_suspendidas (
  id uuid primary key,
  cliente_id uuid references public.clientes(id),
  estado text not null default 'suspendida' check (estado in ('suspendida', 'retomada', 'convertida', 'anulada')),
  version integer not null default 1 check (version between 1 and 1000),
  creada_por uuid not null references public.perfiles(id),
  creada timestamptz not null default now(),
  actualizada timestamptz not null default now(),
  retomada timestamptz,
  retomada_por uuid references public.perfiles(id),
  venta_id uuid unique references public.ventas_taller(id),
  convertida timestamptz,
  anulada timestamptz,
  anulada_por uuid references public.perfiles(id),
  motivo_anulacion text,
  constraint ventas_suspendidas_conversion check (
    (estado = 'convertida') = (venta_id is not null and convertida is not null)
  ),
  constraint ventas_suspendidas_anulacion check (
    (estado = 'anulada') = (anulada is not null)
    and (anulada is null or (anulada_por is not null and length(btrim(motivo_anulacion)) between 3 and 240))
  )
);

create table public.ventas_suspendidas_lineas (
  id uuid primary key default gen_random_uuid(),
  suspendida_id uuid not null references public.ventas_suspendidas(id),
  version integer not null,
  orden integer not null check (orden between 1 and 20),
  producto_id text not null references public.productos(legacy_id),
  nombre text not null,
  unidad text not null,
  almacen text not null check (length(almacen) between 1 and 150),
  cantidad numeric(8,3) not null check (cantidad > 0 and cantidad < 1000),
  precio_con_igv numeric(12,2) not null check (precio_con_igv > 0),
  importe numeric(12,2) generated always as (round(cantidad * precio_con_igv, 2)) stored,
  unique (suspendida_id, version, orden),
  unique (suspendida_id, version, producto_id, almacen)
);

create index ventas_suspendidas_abiertas on public.ventas_suspendidas (creada_por, actualizada desc)
  where estado in ('suspendida', 'retomada');

alter table public.ventas_suspendidas enable row level security;
alter table public.ventas_suspendidas_lineas enable row level security;
revoke all on public.ventas_suspendidas, public.ventas_suspendidas_lineas from public, anon, authenticated, service_role;
grant select on public.ventas_suspendidas, public.ventas_suspendidas_lineas to authenticated;
create policy lectura_propietario on public.ventas_suspendidas for select to authenticated
  using ((select privado.rol_sistema()) = 'admin'
    or ((select privado.rol_sistema()) = 'vendedor' and creada_por = (select auth.uid())));
create policy lectura_propietario on public.ventas_suspendidas_lineas for select to authenticated
  using (exists (select 1 from public.ventas_suspendidas s where s.id = suspendida_id));
create trigger auditoria_ventas_suspendidas after insert or update or delete on public.ventas_suspendidas
  for each row execute function privado.registrar_auditoria();
create trigger auditoria_ventas_suspendidas_lineas after insert or update or delete on public.ventas_suspendidas_lineas
  for each row execute function privado.registrar_auditoria();

-- Valida y guarda las líneas de una versión. Usa el precio vigente del catálogo como referencia.
create function privado.guardar_lineas_suspendida(p_id uuid, p_version integer, p_items jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_item jsonb;
  v_posicion bigint;
  v_producto public.productos;
  v_cantidad numeric;
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 20 then
    raise exception 'Registra entre 1 y 20 líneas' using errcode = '22023';
  end if;
  for v_item, v_posicion in select value, ordinality from jsonb_array_elements(p_items) with ordinality loop
    if coalesce(length(v_item->>'producto'), 0) not between 1 and 150
      or coalesce(length(v_item->>'almacen'), 0) not between 1 and 150
      or coalesce(v_item->>'cantidad', '') !~ '^[0-9]{1,3}(\.[0-9]{1,3})?$' then
      raise exception 'Producto, almacén o cantidad inválidos' using errcode = '22023';
    end if;
    v_cantidad := (v_item->>'cantidad')::numeric;
    if v_cantidad <= 0 then
      raise exception 'La cantidad debe ser mayor que cero' using errcode = '22023';
    end if;
    select * into v_producto from public.productos
    where legacy_id = v_item->>'producto' and activo and tipo = 'almacenable'
      and round(precio_minorista, 2) between 0.01 and 999999.99;
    if not found or not exists (select 1 from privado.almacenes_stock_erp() a where a.id = v_item->>'almacen') then
      raise exception 'El producto o el almacén ya no está disponible para la venta' using errcode = '22023';
    end if;
    if exists (select 1 from public.ventas_suspendidas_lineas l where l.suspendida_id = p_id
      and l.version = p_version and l.producto_id = v_producto.legacy_id and l.almacen = v_item->>'almacen') then
      raise exception 'Cada producto y almacén va en una sola línea' using errcode = '22023';
    end if;
    insert into public.ventas_suspendidas_lineas
      (suspendida_id, version, orden, producto_id, nombre, unidad, almacen, cantidad, precio_con_igv)
    values (p_id, p_version, v_posicion::int, v_producto.legacy_id, left(btrim(v_producto.nombre), 1000),
      v_producto.unidad, v_item->>'almacen', v_cantidad, round(v_producto.precio_minorista, 2));
  end loop;
end $$;

create function public.suspender_venta_erp(p_id uuid, p_cliente uuid, p_items jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := privado.rol_sistema();
  v_fila public.ventas_suspendidas;
  v_version integer;
begin
  if coalesce(v_rol, '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null then
    raise exception 'Venta suspendida inválida' using errcode = '22023';
  end if;
  if p_cliente is not null and not exists (select 1 from public.clientes where id = p_cliente and activo) then
    raise exception 'Cliente no disponible' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('venta-suspendida:' || p_id::text, 0));
  if exists (select 1 from public.ventas_taller where id = p_id) then
    raise exception 'La venta ya está registrada: no se puede suspender' using errcode = '22023';
  end if;

  select * into v_fila from public.ventas_suspendidas where id = p_id for update;
  if not found then
    if (select count(*) from public.ventas_suspendidas
        where creada_por = auth.uid() and estado in ('suspendida', 'retomada')) >= 10 then
      raise exception 'Tienes diez ventas suspendidas: retoma o anula alguna antes de suspender otra' using errcode = '22023';
    end if;
    insert into public.ventas_suspendidas (id, cliente_id, creada_por)
    values (p_id, p_cliente, auth.uid());
    perform privado.guardar_lineas_suspendida(p_id, 1, p_items);
    return p_id;
  end if;

  if v_fila.creada_por <> auth.uid() and v_rol <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if v_fila.estado not in ('suspendida', 'retomada') then
    raise exception 'La venta suspendida ya se registró o se anuló' using errcode = '22023';
  end if;
  if v_fila.cliente_id is distinct from p_cliente then
    raise exception 'La venta suspendida es de otro cliente' using errcode = '22023';
  end if;
  -- Reintento con las mismas líneas: no crea otra versión.
  if v_fila.estado = 'suspendida' and (
    select jsonb_agg(jsonb_build_object('producto', l.producto_id, 'almacen', l.almacen, 'cantidad', l.cantidad) order by l.orden)
    from public.ventas_suspendidas_lineas l where l.suspendida_id = p_id and l.version = v_fila.version
  ) = (
    select jsonb_agg(jsonb_build_object('producto', x->>'producto', 'almacen', x->>'almacen',
      'cantidad', (x->>'cantidad')::numeric) order by o)
    from jsonb_array_elements(case when jsonb_typeof(p_items) = 'array' then p_items else '[]'::jsonb end)
      with ordinality as t(x, o)
    where coalesce(x->>'cantidad', '') ~ '^[0-9]{1,3}(\.[0-9]{1,3})?$'
  ) then
    return p_id;
  end if;
  v_version := v_fila.version + 1;
  update public.ventas_suspendidas
  set version = v_version, estado = 'suspendida', actualizada = now()
  where id = p_id;
  perform privado.guardar_lineas_suspendida(p_id, v_version, p_items);
  return p_id;
end $$;

-- Retomar: devuelve las líneas con el precio guardado, el precio y la existencia actuales.
-- No reserva stock: la venta se valida de nuevo al confirmarla.
create function public.retomar_venta_suspendida(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := privado.rol_sistema();
  v_fila public.ventas_suspendidas;
begin
  if coalesce(v_rol, '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_fila from public.ventas_suspendidas where id = p_id for update;
  if not found or (v_fila.creada_por <> auth.uid() and v_rol <> 'admin') then
    raise exception 'Venta suspendida no encontrada' using errcode = '22023';
  end if;
  if v_fila.estado not in ('suspendida', 'retomada') then
    raise exception 'La venta suspendida ya se registró o se anuló' using errcode = '22023';
  end if;
  update public.ventas_suspendidas
  set estado = 'retomada', retomada = now(), retomada_por = auth.uid(), actualizada = now()
  where id = p_id;
  return jsonb_build_object(
    'id', v_fila.id,
    'cliente_id', v_fila.cliente_id,
    'lineas', coalesce((
      select jsonb_agg(jsonb_build_object(
          'producto_id', l.producto_id, 'nombre', coalesce(p.nombre, l.nombre),
          'unidad', coalesce(p.unidad, l.unidad), 'almacen', l.almacen, 'cantidad', l.cantidad,
          'precio_guardado', l.precio_con_igv,
          'precio', case when p.activo and p.tipo = 'almacenable' then round(p.precio_minorista, 2) end,
          'existencia', coalesce((
            select s.existencia from privado.buscar_stock_erp(l.producto_id, false) s
            where s.producto_id = l.producto_id and s.almacen = l.almacen
          ), 0)
        ) order by l.orden)
      from public.ventas_suspendidas_lineas l
      left join public.productos p on p.legacy_id = l.producto_id
      where l.suspendida_id = p_id and l.version = v_fila.version
    ), '[]'::jsonb)
  );
end $$;

create function public.anular_venta_suspendida(p_id uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := privado.rol_sistema();
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_fila public.ventas_suspendidas;
begin
  if coalesce(v_rol, '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo de la anulación (de 3 a 240 caracteres)' using errcode = '22023';
  end if;
  select * into v_fila from public.ventas_suspendidas where id = p_id for update;
  if not found or (v_fila.creada_por <> auth.uid() and v_rol <> 'admin') then
    raise exception 'Venta suspendida no encontrada' using errcode = '22023';
  end if;
  if v_fila.estado = 'anulada' then return; end if;
  if v_fila.estado = 'convertida' then
    raise exception 'La venta ya se registró: anúlala desde la venta' using errcode = '22023';
  end if;
  update public.ventas_suspendidas
  set estado = 'anulada', anulada = now(), anulada_por = auth.uid(), motivo_anulacion = v_motivo,
    actualizada = now()
  where id = p_id;
end $$;

create function public.listar_ventas_suspendidas_erp(p_cliente uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_rol text := privado.rol_sistema();
begin
  if coalesce(v_rol, '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', s.id, 'estado', s.estado, 'actualizada', s.actualizada,
        'cliente_id', s.cliente_id, 'cliente', coalesce(c.nombre, 'Cliente de mostrador'),
        'creada_por', pf.nombre, 'propia', s.creada_por = auth.uid(),
        'lineas', (select count(*) from public.ventas_suspendidas_lineas l
          where l.suspendida_id = s.id and l.version = s.version),
        'total', (select coalesce(sum(l.importe), 0) from public.ventas_suspendidas_lineas l
          where l.suspendida_id = s.id and l.version = s.version)
      ) order by s.actualizada desc)
    from public.ventas_suspendidas s
    left join public.clientes c on c.id = s.cliente_id
    join public.perfiles pf on pf.id = s.creada_por
    where s.estado in ('suspendida', 'retomada')
      and (v_rol = 'admin' or s.creada_por = auth.uid())
      and (p_cliente is null or s.cliente_id = p_cliente)
  ), '[]'::jsonb);
end $$;

-- La venta registrada con el identificador de una suspendida la deja convertida.
create function privado.convertir_venta_suspendida() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_fila public.ventas_suspendidas;
begin
  select * into v_fila from public.ventas_suspendidas where id = new.id for update;
  if not found then return new; end if;
  if v_fila.estado not in ('suspendida', 'retomada') then
    raise exception 'La venta suspendida ya se registró o se anuló' using errcode = '22023';
  end if;
  if v_fila.creada_por <> new.registrada_por and coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Solo quien suspendió la venta o un admin puede registrarla' using errcode = '42501';
  end if;
  if v_fila.cliente_id is distinct from new.cliente_mostrador_id then
    raise exception 'La venta suspendida es de otro cliente' using errcode = '22023';
  end if;
  update public.ventas_suspendidas
  set estado = 'convertida', venta_id = new.id, convertida = now(), actualizada = now()
  where id = new.id;
  return new;
end $$;

create trigger convertir_venta_suspendida after insert on public.ventas_taller
  for each row execute function privado.convertir_venta_suspendida();

revoke all on function privado.guardar_lineas_suspendida(uuid, integer, jsonb),
  privado.convertir_venta_suspendida()
  from public, anon, authenticated, service_role;
revoke all on function public.suspender_venta_erp(uuid, uuid, jsonb), public.retomar_venta_suspendida(uuid),
  public.anular_venta_suspendida(uuid, text), public.listar_ventas_suspendidas_erp(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.suspender_venta_erp(uuid, uuid, jsonb), public.retomar_venta_suspendida(uuid),
  public.anular_venta_suspendida(uuid, text), public.listar_ventas_suspendidas_erp(uuid)
  to authenticated;
