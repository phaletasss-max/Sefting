create table public.stock_operativo_saldos (
  producto_id text not null references public.productos(legacy_id),
  almacen text not null,
  ajuste_neto numeric(18,4) not null default 0,
  primary key (producto_id, almacen)
);

create table public.movimientos_stock_erp (
  id uuid primary key default gen_random_uuid(),
  producto_id text not null references public.productos(legacy_id),
  almacen text not null,
  variacion numeric(14,4) not null check (variacion <> 0),
  tipo text not null check (tipo in ('compra', 'venta', 'devolucion', 'ajuste')),
  referencia uuid not null,
  registrado timestamptz not null default now(),
  registrado_por uuid not null references public.perfiles(id)
);

create index movimientos_stock_erp_fecha_idx on public.movimientos_stock_erp (registrado desc, id desc);
create index movimientos_stock_erp_producto_idx on public.movimientos_stock_erp (producto_id, almacen, registrado desc);

alter table public.stock_operativo_saldos enable row level security;
alter table public.movimientos_stock_erp enable row level security;
revoke all on public.stock_operativo_saldos, public.movimientos_stock_erp
  from public, anon, authenticated, service_role;

create trigger auditoria_movimientos_stock_erp after insert on public.movimientos_stock_erp
  for each row execute function privado.registrar_auditoria();

create function privado.almacenes_stock_erp() returns table(id text)
language sql stable set search_path = '' as $$
  with almacenes as (
    select almacen_legacy_id as id from public.existencias where length(btrim(almacen_legacy_id)) > 0
    union
    select almacen from public.stock_operativo_saldos
  )
  select id from almacenes
  union all
  select 'principal'::text where not exists (select 1 from almacenes);
$$;

create function public.almacenes_stock_erp() returns table(id text)
language sql stable security definer set search_path = '' as $$
  select a.id from privado.almacenes_stock_erp() a
  where (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
  order by a.id;
$$;

-- Reject changes to the opening snapshot of a live product and warehouse.
-- Idempotent imports of unchanged rows keep working once operations have begun.
create function privado.proteger_apertura_stock_erp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old is not distinct from new then return new; end if;
  if tg_op = 'INSERT' and exists (
    select 1 from public.existencias e where e.legacy_id = new.legacy_id
      and e.producto_legacy_id = new.producto_legacy_id and e.almacen_legacy_id = new.almacen_legacy_id
      and e.fisico = new.fisico
  ) then return new; end if;

  perform p.legacy_id from public.productos p
  where p.legacy_id = any(array[
    case when tg_op <> 'INSERT' then old.producto_legacy_id end,
    case when tg_op <> 'DELETE' then new.producto_legacy_id end
  ]) order by p.legacy_id collate "C" for no key update;

  if (tg_op <> 'INSERT' and exists (
    select 1 from public.stock_operativo_saldos s
    where s.producto_id = old.producto_legacy_id and s.almacen = old.almacen_legacy_id
  )) or (tg_op <> 'DELETE' and exists (
    select 1 from public.stock_operativo_saldos s
    where s.producto_id = new.producto_legacy_id and s.almacen = new.almacen_legacy_id
  )) then
    raise exception 'La apertura de un repuesto con movimientos no se puede volver a importar' using errcode = '22023';
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

create trigger proteger_apertura_stock_erp before insert or update or delete on public.existencias
  for each row execute function privado.proteger_apertura_stock_erp();

create function privado.mover_stock_erp(
  p_producto text, p_almacen text, p_delta numeric, p_tipo text, p_referencia uuid
) returns uuid language plpgsql set search_path = '' as $$
declare
  saldo_apertura numeric;
  ajuste_nuevo numeric;
  id_movimiento uuid;
begin
  if p_referencia is null or auth.uid() is null or p_delta is null or p_delta = 0
    or abs(p_delta) > 9999999999.9999 or scale(p_delta) > 4
    or coalesce(p_tipo, '') not in ('compra', 'venta', 'devolucion', 'ajuste')
    or (p_tipo = 'venta' and p_delta >= 0)
    or (p_tipo in ('compra', 'devolucion') and p_delta <= 0) then
    raise exception 'Movimiento de stock inválido' using errcode = '22023';
  end if;

  -- The legacy importer takes this same advisory lock in exclusive mode.
  perform pg_advisory_xact_lock_shared(202611300002);
  perform legacy_id from public.productos
  where legacy_id = p_producto and (p_tipo = 'devolucion' or (activo and tipo = 'almacenable')) for no key update;
  if not found then
    raise exception 'Repuesto almacenable no disponible' using errcode = '22023';
  end if;
  if not exists (select 1 from privado.almacenes_stock_erp() a where a.id = p_almacen) then
    raise exception 'Almacén no disponible' using errcode = '22023';
  end if;

  select coalesce(sum(fisico), 0) into saldo_apertura from public.existencias
  where producto_legacy_id = p_producto and almacen_legacy_id = p_almacen;

  insert into public.stock_operativo_saldos as s (producto_id, almacen, ajuste_neto)
  values (p_producto, p_almacen, p_delta)
  on conflict (producto_id, almacen) do update set ajuste_neto = s.ajuste_neto + excluded.ajuste_neto
  returning ajuste_neto into ajuste_nuevo;

  if p_delta < 0 and saldo_apertura + ajuste_nuevo < 0 then
    raise exception 'Stock insuficiente' using errcode = '22023';
  end if;

  insert into public.movimientos_stock_erp (producto_id, almacen, variacion, tipo, referencia, registrado_por)
  values (p_producto, p_almacen, p_delta, p_tipo, p_referencia, auth.uid())
  returning id into id_movimiento;
  return id_movimiento;
end $$;

create function public.ajustar_stock_erp(
  p_id uuid, p_producto text, p_almacen text, p_delta numeric
) returns uuid language plpgsql security definer set search_path = '' as $$
declare existente public.movimientos_stock_erp;
begin
  if (select privado.rol_sistema()) is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null then raise exception 'Movimiento de stock inválido' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ajuste-stock:' || p_id::text, 0));
  select * into existente from public.movimientos_stock_erp where tipo = 'ajuste' and referencia = p_id;
  if found then
    if existente.producto_id = p_producto and existente.almacen = p_almacen
      and existente.variacion = p_delta and existente.registrado_por = auth.uid() then
      return existente.id;
    end if;
    raise exception 'La referencia corresponde a otro ajuste' using errcode = '22023';
  end if;
  return privado.mover_stock_erp(p_producto, p_almacen, p_delta, 'ajuste', p_id);
end $$;

create unique index movimientos_stock_erp_ajuste_una_vez_idx on public.movimientos_stock_erp (referencia)
  where tipo = 'ajuste';

create function privado.buscar_stock_erp(p_termino text, p_solo_vendible boolean)
returns table(producto_id text, nombre text, unidad text, almacen text, existencia numeric, precio numeric)
language sql stable set search_path = '' as $$
  with productos as (
    select p.legacy_id, p.nombre, p.unidad, round(p.precio_minorista, 2) as precio from public.productos p
    where (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
      and p.activo and p.tipo = 'almacenable' and length(btrim(p.nombre)) > 0
      and (not p_solo_vendible or round(p.precio_minorista, 2) between 0.01 and 999999.99)
      and coalesce(length(p_termino), 0) <= 80
      and (coalesce(btrim(p_termino), '') = ''
        or strpos(lower(p.legacy_id), lower(btrim(p_termino))) > 0
        or strpos(lower(p.nombre), lower(btrim(p_termino))) > 0
        or strpos(lower(p.marca), lower(btrim(p_termino))) > 0)
    order by (p.legacy_id = btrim(p_termino)) desc nulls last, p.nombre, p.legacy_id
    limit case when p_solo_vendible then null else 30 end
  )
  select p.legacy_id, p.nombre, p.unidad, a.id, saldo.existencia, p.precio
  from productos p cross join privado.almacenes_stock_erp() a
  left join public.stock_operativo_saldos s on s.producto_id = p.legacy_id and s.almacen = a.id
  cross join lateral (
    select coalesce((select sum(e.fisico) from public.existencias e
      where e.producto_legacy_id = p.legacy_id and e.almacen_legacy_id = a.id), 0)
      + coalesce(s.ajuste_neto, 0) as existencia
  ) saldo
  where not p_solo_vendible or saldo.existencia >= 0.001
  order by (p.legacy_id = btrim(p_termino)) desc nulls last, p.nombre, p.legacy_id, a.id
  limit case when p_solo_vendible then 40 else null end;
$$;

create function public.buscar_stock_erp(p_termino text)
returns table(producto_id text, nombre text, unidad text, almacen text, existencia numeric)
language sql stable security definer set search_path = '' as $$
  select producto_id, nombre, unidad, almacen, existencia
  from privado.buscar_stock_erp(p_termino, false);
$$;

create function public.kardex_stock_erp(p_termino text, p_almacen text, p_pagina integer)
returns table(id uuid, producto text, unidad text, almacen text, variacion numeric, tipo text, referencia uuid, registrado timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.id, p.nombre, p.unidad, m.almacen, m.variacion, m.tipo, m.referencia, m.registrado
  from public.movimientos_stock_erp m join public.productos p on p.legacy_id = m.producto_id
  where (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
    and (coalesce(p_almacen, '') = '' or m.almacen = p_almacen)
    and coalesce(length(p_termino), 0) <= 80
    and (coalesce(btrim(p_termino), '') = ''
      or strpos(lower(p.nombre), lower(btrim(p_termino))) > 0
      or strpos(lower(p.legacy_id), lower(btrim(p_termino))) > 0
      or m.referencia::text = btrim(p_termino))
  order by m.registrado desc, m.id desc limit 26 offset ((greatest(1, least(coalesce(p_pagina, 1), 1000)) - 1) * 25);
$$;

create or replace function public.consultar_existencias_sistema(termino text, pagina integer)
returns table(nombre text, categoria text, marca text, unidad text, existencia numeric)
language sql stable security definer set search_path = '' as $$
  select p.nombre, p.categoria, p.marca, p.unidad,
    coalesce((select sum(e.fisico) from public.existencias e where e.producto_legacy_id = p.legacy_id), 0)
      + coalesce((select sum(s.ajuste_neto) from public.stock_operativo_saldos s where s.producto_id = p.legacy_id), 0)
  from public.productos p
  where (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
    and p.tipo = 'almacenable' and length(trim(p.nombre)) > 0
    and coalesce(length(termino), 0) <= 80
    and (coalesce(trim(termino), '') = ''
      or strpos(lower(p.nombre), lower(trim(termino))) > 0
      or strpos(lower(p.marca), lower(trim(termino))) > 0)
  order by p.nombre, p.legacy_id
  limit 26 offset ((greatest(1, least(coalesce(pagina, 1), 1000)) - 1) * 25);
$$;

revoke all on function privado.almacenes_stock_erp(), privado.proteger_apertura_stock_erp(), privado.buscar_stock_erp(text, boolean),
  privado.mover_stock_erp(text, text, numeric, text, uuid), public.almacenes_stock_erp(),
  public.ajustar_stock_erp(uuid, text, text, numeric), public.buscar_stock_erp(text),
  public.kardex_stock_erp(text, text, integer) from public, anon, authenticated, service_role;
grant execute on function public.almacenes_stock_erp(), public.ajustar_stock_erp(uuid, text, text, numeric),
  public.buscar_stock_erp(text), public.kardex_stock_erp(text, text, integer) to authenticated;
