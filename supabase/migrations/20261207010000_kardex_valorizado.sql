-- PT-01.1 · Kardex valorizado: cada movimiento guarda su costo y el saldo que deja.
-- Método: promedio ponderado móvil.
--   · Una entrada recalcula costo_promedio = (valor + cantidad · costo) / (saldo + cantidad).
--   · Una salida sale al promedio vigente y no lo cambia.
--   · Con saldo cero el promedio queda en el último valor y el valor del saldo queda en 0.
-- privado.mover_stock_erp conserva su firma: las compras toman el costo de su línea y las
-- devoluciones el costo con que salió la venta, así que ventas, compras y devoluciones no cambian.

alter table public.movimientos_stock_erp
  add column secuencia bigint generated always as identity,
  add column fecha timestamptz,
  add column tipo_sunat text check (tipo_sunat ~ '^[0-9]{2}$'),
  add column costo_unitario numeric(14,6) check (costo_unitario >= 0),
  add column costo_total numeric(12,2),
  add column saldo_cantidad numeric(14,4),
  add column costo_promedio numeric(14,6) check (costo_promedio >= 0),
  add column saldo_valor numeric(12,2),
  add column costo_manual boolean not null default false,
  add column origen_id uuid references public.movimientos_stock_erp(id),
  add column nota text check (length(nota) <= 240);

update public.movimientos_stock_erp set fecha = registrado,
  tipo_sunat = case tipo when 'compra' then '02' when 'venta' then '01' when 'devolucion' then '05' else '99' end;
alter table public.movimientos_stock_erp
  alter column fecha set default now(),
  alter column fecha set not null,
  drop constraint movimientos_stock_erp_tipo_check,
  add constraint movimientos_stock_erp_tipo_check check (
    tipo in ('compra', 'venta', 'devolucion', 'ajuste', 'saldo_inicial', 'transferencia', 'conteo')
  );

create index movimientos_stock_erp_kardex_idx on public.movimientos_stock_erp (producto_id, almacen, fecha, secuencia);
create index movimientos_stock_erp_referencia_idx on public.movimientos_stock_erp (referencia);

create table public.saldos_stock_erp (
  producto_id text not null references public.productos(legacy_id),
  almacen text not null,
  cantidad numeric(14,4) not null default 0,
  costo_promedio numeric(14,6) not null default 0 check (costo_promedio >= 0),
  valor numeric(12,2) not null default 0,
  actualizado timestamptz not null default now(),
  primary key (producto_id, almacen)
);

alter table public.saldos_stock_erp enable row level security;
revoke all on public.saldos_stock_erp from public, anon, authenticated, service_role;
grant select on public.saldos_stock_erp to authenticated;
-- El saldo valorizado muestra costos: solo administración lo lee directamente.
create policy saldos_stock_erp_lectura on public.saldos_stock_erp for select to authenticated
  using ((select privado.rol_sistema()) = 'admin');

-- Código de la Tabla 12 de SUNAT para cada tipo interno de movimiento.
create function privado.tipo_sunat_stock_erp(p_tipo text, p_delta numeric) returns text
language sql immutable set search_path = '' as $$
  select case p_tipo
    when 'saldo_inicial' then '16'
    when 'compra' then '02'
    when 'venta' then '01'
    when 'devolucion' then '05'
    when 'transferencia' then '11'
    when 'conteo' then '28'
    else '99'
  end;
$$;

-- Aplica un movimiento al saldo (cantidad, valor, promedio) con promedio ponderado móvil.
create function privado.valorizar_stock_erp(
  p_cantidad numeric, p_valor numeric, p_promedio numeric, p_delta numeric, p_costo numeric,
  out costo_unitario numeric, out costo_total numeric, out saldo_cantidad numeric,
  out costo_promedio numeric, out saldo_valor numeric
) language plpgsql immutable set search_path = '' as $$
begin
  saldo_cantidad := p_cantidad + p_delta;
  if p_delta > 0 then
    costo_unitario := round(greatest(coalesce(p_costo, p_promedio, 0), 0), 6);
    costo_total := round(p_delta * costo_unitario, 2);
    saldo_valor := p_valor + costo_total;
    costo_promedio := case when saldo_cantidad > 0 then round(saldo_valor / saldo_cantidad, 6)
      else costo_unitario end;
  else
    costo_unitario := round(greatest(coalesce(p_promedio, 0), 0), 6);
    if saldo_cantidad = 0 and p_cantidad > 0 then
      -- La última unidad se lleva el valor restante: el saldo queda en cero sin residuos de redondeo.
      costo_total := p_valor;
      saldo_valor := 0;
    else
      costo_total := round(-p_delta * costo_unitario, 2);
      saldo_valor := p_valor - costo_total;
    end if;
    costo_promedio := round(greatest(coalesce(p_promedio, 0), 0), 6);
  end if;
end $$;

-- Núcleo del kardex: valida, bloquea el saldo, valoriza y registra el movimiento.
-- p_costo: costo unitario de una entrada (null = promedio vigente o costo del maestro).
-- p_origen: movimiento del que toma su costo una entrada (devolución o transferencia).
create function privado.registrar_movimiento_stock_erp(
  p_producto text, p_almacen text, p_delta numeric, p_tipo text, p_referencia uuid,
  p_costo numeric, p_origen uuid
) returns uuid language plpgsql set search_path = '' as $$
declare
  saldo_apertura numeric;
  ajuste_nuevo numeric;
  v_saldo public.saldos_stock_erp;
  v_costo numeric := p_costo;
  v_manual boolean := p_costo is not null;
  v_valor record;
  id_movimiento uuid;
begin
  if p_referencia is null or auth.uid() is null or p_delta is null or p_delta = 0
    or abs(p_delta) > 9999999999.9999 or scale(p_delta) > 4
    or coalesce(p_tipo, '') not in ('compra', 'venta', 'devolucion', 'ajuste')
    or (p_tipo = 'venta' and p_delta >= 0)
    or (p_tipo in ('compra', 'devolucion') and p_delta <= 0)
    or (p_costo is not null and (p_costo < 0 or p_costo > 99999999.999999)) then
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

  insert into public.saldos_stock_erp (producto_id, almacen) values (p_producto, p_almacen)
  on conflict (producto_id, almacen) do nothing;
  select * into strict v_saldo from public.saldos_stock_erp
  where producto_id = p_producto and almacen = p_almacen for update;

  if p_delta > 0 and v_costo is null then
    if p_origen is not null then
      select m.costo_unitario into v_costo from public.movimientos_stock_erp m where m.id = p_origen;
    end if;
    if v_costo is null and v_saldo.costo_promedio > 0 then
      v_costo := v_saldo.costo_promedio;
    end if;
    if v_costo is null then
      select coalesce(round(p.costo, 6), 0) into v_costo from public.productos p where p.legacy_id = p_producto;
    end if;
  end if;

  select * into v_valor from privado.valorizar_stock_erp(
    v_saldo.cantidad, v_saldo.valor, v_saldo.costo_promedio, p_delta, v_costo
  );

  insert into public.movimientos_stock_erp (
    producto_id, almacen, variacion, tipo, referencia, registrado_por, tipo_sunat,
    costo_unitario, costo_total, saldo_cantidad, costo_promedio, saldo_valor, costo_manual, origen_id
  ) values (
    p_producto, p_almacen, p_delta, p_tipo, p_referencia, auth.uid(), privado.tipo_sunat_stock_erp(p_tipo, p_delta),
    v_valor.costo_unitario, v_valor.costo_total, v_valor.saldo_cantidad, v_valor.costo_promedio,
    v_valor.saldo_valor, v_manual and p_origen is null, p_origen
  ) returning id into id_movimiento;

  update public.saldos_stock_erp set cantidad = v_valor.saldo_cantidad, valor = v_valor.saldo_valor,
    costo_promedio = v_valor.costo_promedio, actualizado = now()
  where producto_id = p_producto and almacen = p_almacen;
  return id_movimiento;
end $$;

-- Firma conocida por ventas, compras y devoluciones. Deriva el costo de cada entrada:
--   · compra: costo unitario de la línea de la orden (código 02);
--   · devolución o anulación: costo con que salió la venta original (código 05);
--   · ajuste positivo: promedio vigente (o costo del maestro si aún no hay promedio).
create or replace function privado.mover_stock_erp(
  p_producto text, p_almacen text, p_delta numeric, p_tipo text, p_referencia uuid
) returns uuid language plpgsql set search_path = '' as $$
declare
  v_costo numeric;
  v_origen uuid;
begin
  if p_tipo = 'compra' then
    select l.costo_unitario into v_costo from public.lineas_compra_erp l
    where l.compra_id = p_referencia and l.producto = p_producto and l.almacen = p_almacen
    order by l.orden limit 1;
  elsif p_tipo = 'devolucion' then
    select m.id into v_origen from public.movimientos_stock_erp m
    where m.tipo = 'venta' and m.referencia = p_referencia and m.producto_id = p_producto
      and m.almacen = p_almacen and m.costo_unitario is not null
    order by m.fecha desc, m.secuencia desc limit 1;
  end if;
  return privado.registrar_movimiento_stock_erp(p_producto, p_almacen, p_delta, p_tipo, p_referencia, v_costo, v_origen);
end $$;

revoke all on function privado.tipo_sunat_stock_erp(text, numeric),
  privado.valorizar_stock_erp(numeric, numeric, numeric, numeric, numeric),
  privado.registrar_movimiento_stock_erp(text, text, numeric, text, uuid, numeric, uuid),
  privado.mover_stock_erp(text, text, numeric, text, uuid)
  from public, anon, authenticated, service_role;
