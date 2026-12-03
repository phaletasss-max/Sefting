create table public.proveedores_erp (
  id uuid primary key,
  nombre text not null check (length(nombre) between 2 and 120),
  ruc text unique check (ruc ~ '^[0-9]{11}$'),
  contacto text check (length(contacto) <= 120),
  creado_por uuid not null references public.perfiles(id),
  creado_en timestamptz not null default now()
);

create table public.compras_erp (
  id uuid primary key,
  numero bigint generated always as identity unique,
  proveedor_id uuid not null references public.proveedores_erp(id),
  proveedor_nombre text not null,
  total numeric(14,2) not null default 0 check (total >= 0),
  creada_por uuid not null references public.perfiles(id),
  creada_en timestamptz not null default now(),
  recibida_en timestamptz,
  recibida_por uuid references public.perfiles(id),
  referencia_proveedor text check (length(referencia_proveedor) <= 100),
  vence date check (isfinite(vence)),
  unique (proveedor_id, referencia_proveedor)
);

create table public.lineas_compra_erp (
  id uuid primary key default gen_random_uuid(),
  compra_id uuid not null references public.compras_erp(id),
  orden integer not null,
  producto text not null references public.productos(legacy_id),
  producto_nombre text not null,
  almacen text not null,
  cantidad numeric(8,3) not null check (cantidad > 0),
  costo_unitario numeric(10,2) not null check (costo_unitario > 0),
  subtotal numeric(14,2) generated always as (round(cantidad * costo_unitario,2)) stored,
  unique (compra_id, orden),
  unique (compra_id, producto, almacen)
);

create table public.pagos_proveedor_erp (
  id uuid primary key,
  compra_id uuid not null references public.compras_erp(id),
  importe numeric(14,2) not null check (importe > 0),
  medio text not null check (medio in ('efectivo','transferencia','tarjeta','billetera')),
  referencia text check (length(referencia) <= 100),
  registrado_por uuid not null references public.perfiles(id),
  registrado_en timestamptz not null default now()
);

create index pagos_proveedor_erp_compra_idx on public.pagos_proveedor_erp(compra_id, registrado_en desc);
create index compras_erp_creada_idx on public.compras_erp(creada_en desc, numero desc);
create index compras_erp_recibida_idx on public.compras_erp(recibida_en desc, numero desc) where recibida_en is not null;

do $$
declare tabla text;
begin
  foreach tabla in array array['proveedores_erp','compras_erp','lineas_compra_erp','pagos_proveedor_erp'] loop
    execute format('alter table public.%I enable row level security', tabla);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', tabla);
    execute format('grant select on public.%I to authenticated', tabla);
    execute format('create trigger auditoria_compras_erp after insert or update on public.%I for each row execute function privado.registrar_auditoria()', tabla);
  end loop;
end $$;

create policy proveedores_lectura on public.proveedores_erp for select to authenticated
  using ((select privado.rol_sistema()) = 'admin');
create policy compras_lectura on public.compras_erp for select to authenticated
  using ((select privado.rol_sistema()) = 'admin' or ((select privado.rol_sistema()) = 'caja' and recibida_en is not null));
create policy lineas_compra_lectura on public.lineas_compra_erp for select to authenticated
  using (exists (select 1 from public.compras_erp c where c.id = compra_id));
create policy pagos_proveedor_lectura on public.pagos_proveedor_erp for select to authenticated
  using ((select privado.rol_sistema()) in ('admin','caja'));

create view public.resumen_cxp_erp with (security_invoker = true) as
select c.id, c.numero, c.proveedor_nombre, c.total, c.recibida_en, c.referencia_proveedor, c.vence,
  coalesce(p.pagado, 0) as pagado, c.total - coalesce(p.pagado,0) as saldo
from public.compras_erp c
left join lateral (
  select sum(importe) as pagado from public.pagos_proveedor_erp where compra_id = c.id
) p on true
where c.recibida_en is not null;

revoke all on public.resumen_cxp_erp from public, anon, authenticated, service_role;
grant select on public.resumen_cxp_erp to authenticated;

create function public.crear_proveedor_erp(p_id uuid, p_nombre text, p_ruc text, p_contacto text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_nombre text := btrim(p_nombre);
  v_ruc text := nullif(btrim(p_ruc),'');
  v_contacto text := nullif(btrim(p_contacto),'');
begin
  if coalesce(privado.rol_sistema(),'') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or coalesce(length(v_nombre),0) not between 2 and 120
     or (v_ruc is not null and v_ruc !~ '^[0-9]{11}$') or length(v_contacto) > 120 then
    raise exception 'Proveedor inválido' using errcode = '22023';
  end if;
  insert into public.proveedores_erp(id,nombre,ruc,contacto,creado_por)
  values(p_id,v_nombre,v_ruc,v_contacto,auth.uid()) on conflict(id) do nothing;
  if not found and not exists (
    select 1 from public.proveedores_erp p where p.id = p_id and p.creado_por = auth.uid()
      and p.nombre = v_nombre and p.ruc is not distinct from v_ruc and p.contacto is not distinct from v_contacto
  ) then
    raise exception 'La solicitud ya se usó para otro proveedor' using errcode = '22023';
  end if;
  return p_id;
end $$;

create function public.crear_compra_erp(p_id uuid, p_proveedor uuid, p_lineas jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_proveedor text;
  v_linea jsonb;
  v_posicion bigint;
  v_producto text;
  v_nombre text;
  v_almacen text;
  v_total numeric;
  v_existente boolean;
begin
  if coalesce(privado.rol_sistema(),'') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or p_proveedor is null or jsonb_typeof(p_lineas) is distinct from 'array' then
    raise exception 'Orden inválida' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lineas) not between 1 and 20 then
    raise exception 'Registra entre una y veinte líneas' using errcode = '22023';
  end if;
  select nombre into v_proveedor from public.proveedores_erp where id = p_proveedor;
  if not found then
    raise exception 'Proveedor no encontrado' using errcode = '22023';
  end if;

  insert into public.compras_erp(id,proveedor_id,proveedor_nombre,creada_por)
  values(p_id,p_proveedor,v_proveedor,auth.uid()) on conflict(id) do nothing;
  v_existente := not found;
  if v_existente and not exists (
    select 1 from public.compras_erp c where c.id = p_id and c.proveedor_id = p_proveedor and c.creada_por = auth.uid()
      and (select count(*) from public.lineas_compra_erp l where l.compra_id = p_id) = jsonb_array_length(p_lineas)
  ) then
    raise exception 'La solicitud ya se usó para otra orden' using errcode = '22023';
  end if;

  for v_linea,v_posicion in select value,ordinality from jsonb_array_elements(p_lineas) with ordinality loop
    v_producto := v_linea->>'producto';
    v_almacen := v_linea->>'almacen';
    if coalesce(length(v_producto),0) = 0 or coalesce(length(v_almacen),0) = 0
      or coalesce(v_linea->>'cantidad','') !~ '^[0-9]{1,5}(\.[0-9]{1,3})?$'
      or coalesce(v_linea->>'costo','') !~ '^[0-9]{1,8}(\.[0-9]{1,2})?$' then
      raise exception 'Línea de compra inválida' using errcode = '22023';
    end if;
    if (v_linea->>'cantidad')::numeric <= 0 or (v_linea->>'costo')::numeric <= 0 then
      raise exception 'Cantidad y costo deben ser positivos' using errcode = '22023';
    end if;
    if v_existente then
      if not exists (
        select 1 from public.lineas_compra_erp l where l.compra_id = p_id and l.orden = v_posicion
          and l.producto = v_producto and l.almacen = v_almacen
          and l.cantidad = (v_linea->>'cantidad')::numeric and l.costo_unitario = (v_linea->>'costo')::numeric
      ) then
        raise exception 'La solicitud ya se usó para otra orden' using errcode = '22023';
      end if;
    else
      select p.nombre into v_nombre from public.productos p where p.legacy_id = v_producto and p.activo and p.tipo = 'almacenable';
      if not found or not exists (select 1 from public.almacenes_stock_erp() a where a.id = v_almacen) then
        raise exception 'Producto o almacén no disponible' using errcode = '22023';
      end if;
      insert into public.lineas_compra_erp(compra_id,orden,producto,producto_nombre,almacen,cantidad,costo_unitario)
      values(p_id,v_posicion::int,v_producto,v_nombre,v_almacen,(v_linea->>'cantidad')::numeric,(v_linea->>'costo')::numeric);
    end if;
  end loop;

  if not v_existente then
    select sum(subtotal) into v_total from public.lineas_compra_erp where compra_id = p_id;
    if v_total <= 0 then
      raise exception 'El importe de la orden debe ser positivo' using errcode = '22023';
    end if;
    update public.compras_erp set total = v_total where id = p_id;
  end if;
  return p_id;
end $$;

create function public.recibir_compra_erp(p_compra uuid, p_referencia text, p_vence date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_compra public.compras_erp;
  v_linea public.lineas_compra_erp;
  v_referencia text := nullif(upper(btrim(p_referencia)),'');
begin
  if coalesce(privado.rol_sistema(),'') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_referencia) > 100 or (p_vence is not null and not isfinite(p_vence)) then
    raise exception 'Referencia o vencimiento inválido' using errcode = '22023';
  end if;
  select * into v_compra from public.compras_erp where id = p_compra for update;
  if not found then
    raise exception 'Orden no encontrada' using errcode = '22023';
  end if;
  if v_compra.recibida_en is not null then
    if v_compra.referencia_proveedor is distinct from v_referencia or v_compra.vence is distinct from p_vence then
      raise exception 'La orden ya se recibió con otros datos' using errcode = '22023';
    end if;
    return p_compra;
  end if;

  update public.compras_erp set recibida_en = now(), recibida_por = auth.uid(),
    referencia_proveedor = v_referencia, vence = p_vence where id = p_compra;
  for v_linea in select * from public.lineas_compra_erp where compra_id = p_compra order by producto collate "C", almacen collate "C", orden loop
    perform privado.mover_stock_erp(v_linea.producto,v_linea.almacen,v_linea.cantidad,'compra',p_compra);
  end loop;
  return p_compra;
end $$;

create function public.pagar_compra_erp(p_id uuid, p_compra uuid, p_importe numeric, p_medio text, p_referencia text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_compra public.compras_erp;
  v_pago public.pagos_proveedor_erp;
  v_saldo numeric;
  v_referencia text := nullif(btrim(p_referencia),'');
begin
  if coalesce(privado.rol_sistema(),'') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or p_importe is null or p_importe <= 0 or p_importe > 999999999999.99 or scale(p_importe) > 2
    or coalesce(p_medio,'') not in ('efectivo','tarjeta','transferencia','billetera') or length(v_referencia) > 100 then
    raise exception 'Pago inválido' using errcode = '22023';
  end if;

  select * into v_compra from public.compras_erp where id = p_compra for update;
  if not found or v_compra.recibida_en is null then
    raise exception 'La orden debe estar recibida' using errcode = '22023';
  end if;
  select * into v_pago from public.pagos_proveedor_erp where id = p_id;
  if found then
    if v_pago.compra_id = p_compra and v_pago.importe = p_importe and v_pago.medio = p_medio
      and v_pago.referencia is not distinct from v_referencia and v_pago.registrado_por = auth.uid() then
      return p_id;
    end if;
    raise exception 'La solicitud ya se usó para otro pago' using errcode = '22023';
  end if;

  select v_compra.total - coalesce(sum(importe),0) into v_saldo
    from public.pagos_proveedor_erp where compra_id = p_compra;
  if p_importe > v_saldo then
    raise exception 'El pago excede el saldo' using errcode = '22023';
  end if;
  insert into public.pagos_proveedor_erp(id,compra_id,importe,medio,referencia,registrado_por)
  values(p_id,p_compra,p_importe,p_medio,v_referencia,auth.uid());
  return p_id;
end $$;

revoke all on function public.crear_proveedor_erp(uuid,text,text,text), public.crear_compra_erp(uuid,uuid,jsonb),
  public.recibir_compra_erp(uuid,text,date), public.pagar_compra_erp(uuid,uuid,numeric,text,text)
  from public, anon, authenticated, service_role;
grant execute on function public.crear_proveedor_erp(uuid,text,text,text), public.crear_compra_erp(uuid,uuid,jsonb),
  public.recibir_compra_erp(uuid,text,date), public.pagar_compra_erp(uuid,uuid,numeric,text,text)
  to authenticated;
