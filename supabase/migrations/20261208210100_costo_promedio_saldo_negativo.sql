-- Corrección · Costo promedio de una entrada cuando el saldo es cero o negativo.
--
-- privado.valorizar_stock_erp sumaba el valor de la entrada al valor (negativo) del saldo y lo
-- dividía entre la cantidad que quedaba. Con productos que admiten saldo negativo:
--   · −10 unidades (−50 a S/ 5) y entran 11 a S/ 10 → 1 unidad valorizada en S/ 60;
--   · −2 (−160 a S/ 80) y entran 10 a S/ 100 → promedio 105 en vez de 100;
--   · −10 (−1000) y entran 11 a S/ 80 → promedio −120: la restricción costo_promedio >= 0
--     fallaba y la recepción de la compra daba error.
-- Regla nueva para una entrada con cantidad previa cero o negativa:
--   · cantidad nueva = previa + entrada;
--   · valor nuevo = round(greatest(cantidad nueva, 0) × costo de la entrada, 2);
--   · promedio = costo de la entrada;
--   · la diferencia (valor previo + valor de la entrada − valor nuevo) queda en la columna nueva
--     movimientos_stock_erp.ajuste_valor, para llevarla al costo de ventas. Positiva: lo que salió
--     en negativo costó más de lo registrado; negativa: costó menos.
-- Con saldo previo positivo, y en las salidas, el cálculo no cambia.
-- El kardex (registrar_movimiento_stock_erp) y su recálculo (recalcular_kardex_erp) usan esta
-- función y guardan ajuste_valor, así que un recálculo aplica la misma regla. El diagnóstico del
-- inventario descuenta ajuste_valor al comparar la suma de movimientos con el saldo.

alter table public.movimientos_stock_erp
  add column ajuste_valor numeric(12,2) not null default 0;

-- privado.valorizar_stock_erp: última versión en 20261207010000_kardex_valorizado.sql; cambia la
-- entrada con saldo previo cero o negativo y agrega la salida ajuste_valor (se recrea porque cambia
-- el tipo de retorno).
drop function privado.valorizar_stock_erp(numeric, numeric, numeric, numeric, numeric);
create function privado.valorizar_stock_erp(
  p_cantidad numeric, p_valor numeric, p_promedio numeric, p_delta numeric, p_costo numeric,
  out costo_unitario numeric, out costo_total numeric, out saldo_cantidad numeric,
  out costo_promedio numeric, out saldo_valor numeric, out ajuste_valor numeric
) language plpgsql immutable set search_path = '' as $$
begin
  saldo_cantidad := p_cantidad + p_delta;
  ajuste_valor := 0;
  if p_delta > 0 then
    costo_unitario := round(greatest(coalesce(p_costo, p_promedio, 0), 0), 6);
    costo_total := round(p_delta * costo_unitario, 2);
    if p_cantidad <= 0 then
      -- Sin saldo previo (o negativo) no hay nada que promediar: manda el costo de la entrada.
      costo_promedio := costo_unitario;
      saldo_valor := round(greatest(saldo_cantidad, 0) * costo_unitario, 2);
      ajuste_valor := p_valor + costo_total - saldo_valor;
    else
      saldo_valor := p_valor + costo_total;
      costo_promedio := case when saldo_cantidad > 0 then round(saldo_valor / saldo_cantidad, 6)
        else costo_unitario end;
    end if;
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

-- privado.registrar_movimiento_stock_erp: última versión en 20261207101100_devoluciones_proveedor.sql; solo agrega ajuste_valor al movimiento.
create or replace function privado.registrar_movimiento_stock_erp(
  p_producto text, p_almacen text, p_delta numeric, p_tipo text, p_referencia uuid,
  p_costo numeric, p_origen uuid
) returns uuid language plpgsql set search_path = '' as $$
declare
  v_saldo public.saldos_stock_erp;
  v_costo numeric := p_costo;
  v_manual boolean := p_costo is not null;
  v_valor record;
  id_movimiento uuid;
begin
  if p_referencia is null or (auth.uid() is null and p_tipo <> 'saldo_inicial')
    or p_delta is null or p_delta = 0
    or abs(p_delta) > 9999999999.9999 or scale(p_delta) > 4
    or coalesce(p_tipo, '') not in ('compra', 'venta', 'devolucion', 'ajuste', 'saldo_inicial',
      'transferencia', 'conteo', 'merma', 'consumo', 'devolucion_proveedor')
    or (p_tipo in ('venta', 'merma', 'devolucion_proveedor') and p_delta >= 0)
    or (p_tipo in ('compra', 'devolucion') and p_delta <= 0)
    or (p_costo is not null and (p_costo < 0 or p_costo > 99999999.999999)) then
    raise exception 'Movimiento de stock inválido' using errcode = '22023';
  end if;

  -- The legacy importer takes this same advisory lock in exclusive mode.
  perform pg_advisory_xact_lock_shared(202611300002);
  perform legacy_id from public.productos
  where legacy_id = p_producto
    and (p_tipo in ('devolucion', 'saldo_inicial', 'transferencia', 'merma', 'devolucion_proveedor')
      or (p_tipo = 'consumo' and p_delta > 0)
      or (activo and tipo = 'almacenable')) for no key update;
  if not found then
    raise exception 'Repuesto almacenable no disponible' using errcode = '22023';
  end if;
  if not exists (select 1 from privado.almacenes_stock_erp() a where a.id = p_almacen)
    -- El almacén virtual «en tránsito» solo recibe transferencias y sus diferencias.
    and not (p_tipo in ('transferencia', 'merma') and exists (
      select 1 from public.almacenes a where a.codigo = p_almacen and a.virtual and a.activo)) then
    raise exception 'Almacén no disponible' using errcode = '22023';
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
  if p_delta < 0 and p_tipo <> 'saldo_inicial' and v_valor.saldo_cantidad < 0
    and (p_tipo = 'devolucion_proveedor' or not privado.permite_negativo_erp(p_producto)) then
    raise exception 'Stock insuficiente de % en %: hay %',
      (select p.nombre from public.productos p where p.legacy_id = p_producto),
      coalesce((select a.nombre from public.almacenes a where a.codigo = p_almacen), p_almacen),
      trim_scale(v_saldo.cantidad)
      using errcode = '22023';
  end if;

  insert into public.movimientos_stock_erp (
    producto_id, almacen, variacion, tipo, referencia, registrado_por, tipo_sunat,
    costo_unitario, costo_total, saldo_cantidad, costo_promedio, saldo_valor, costo_manual, origen_id,
    ajuste_valor
  ) values (
    p_producto, p_almacen, p_delta, p_tipo, p_referencia,
    (select pf.id from public.perfiles pf where pf.id = auth.uid()),
    privado.tipo_sunat_stock_erp(p_tipo, p_delta),
    v_valor.costo_unitario, v_valor.costo_total, v_valor.saldo_cantidad, v_valor.costo_promedio,
    v_valor.saldo_valor, v_manual and p_origen is null, p_origen, v_valor.ajuste_valor
  ) returning id into id_movimiento;

  update public.saldos_stock_erp set cantidad = v_valor.saldo_cantidad, valor = v_valor.saldo_valor,
    costo_promedio = v_valor.costo_promedio, actualizado = now()
  where producto_id = p_producto and almacen = p_almacen;
  return id_movimiento;
end $$;

-- privado.recalcular_kardex_erp: última versión en 20261207010100_saldo_inicial_stock.sql; solo agrega ajuste_valor.
create or replace function privado.recalcular_kardex_erp(
  p_producto text, p_almacen text, p_desde timestamptz, p_validar boolean
) returns table(id uuid, antes jsonb, despues jsonb)
language plpgsql set search_path = '' as $$
declare
  v_cantidad numeric := 0;
  v_valor numeric := 0;
  v_promedio numeric := 0;
  v_costo_maestro numeric;
  v_mov public.movimientos_stock_erp;
  v_costo numeric;
  v_res record;
begin
  select coalesce(round(p.costo, 6), 0) into v_costo_maestro from public.productos p where p.legacy_id = p_producto;
  insert into public.saldos_stock_erp (producto_id, almacen) values (p_producto, p_almacen)
  on conflict (producto_id, almacen) do nothing;
  perform 1 from public.saldos_stock_erp s where s.producto_id = p_producto and s.almacen = p_almacen for update;

  select coalesce(m.saldo_cantidad, 0), coalesce(m.saldo_valor, 0), coalesce(m.costo_promedio, 0)
  into v_cantidad, v_valor, v_promedio
  from public.movimientos_stock_erp m
  where m.producto_id = p_producto and m.almacen = p_almacen and m.fecha < p_desde
  order by m.fecha desc, m.secuencia desc limit 1;
  if not found then
    v_cantidad := 0; v_valor := 0; v_promedio := 0;
  end if;

  for v_mov in
    select m.* from public.movimientos_stock_erp m
    where m.producto_id = p_producto and m.almacen = p_almacen and m.fecha >= p_desde
    order by m.fecha, m.secuencia for update
  loop
    v_costo := null;
    if v_mov.variacion > 0 then
      if v_mov.origen_id is not null then
        select o.costo_unitario into v_costo from public.movimientos_stock_erp o where o.id = v_mov.origen_id;
      elsif v_mov.costo_manual then
        v_costo := v_mov.costo_unitario;
      end if;
      if v_costo is null and v_promedio > 0 then v_costo := v_promedio; end if;
      if v_costo is null then v_costo := v_costo_maestro; end if;
    end if;
    select * into v_res from privado.valorizar_stock_erp(v_cantidad, v_valor, v_promedio, v_mov.variacion, v_costo);
    if p_validar and v_mov.variacion < 0 and v_res.saldo_cantidad < 0 and not privado.permite_negativo_erp(p_producto) then
      raise exception 'Stock insuficiente: el % el saldo queda en %',
        to_char(v_mov.fecha at time zone 'America/Lima', 'DD/MM/YYYY HH24:MI'), v_res.saldo_cantidad
        using errcode = '22023';
    end if;
    if v_mov.costo_unitario is distinct from v_res.costo_unitario
      or v_mov.costo_total is distinct from v_res.costo_total
      or v_mov.saldo_cantidad is distinct from v_res.saldo_cantidad
      or v_mov.costo_promedio is distinct from v_res.costo_promedio
      or v_mov.saldo_valor is distinct from v_res.saldo_valor
      or v_mov.ajuste_valor is distinct from v_res.ajuste_valor
      or v_mov.tipo_sunat is null then
      update public.movimientos_stock_erp m set costo_unitario = v_res.costo_unitario,
        costo_total = v_res.costo_total, saldo_cantidad = v_res.saldo_cantidad,
        costo_promedio = v_res.costo_promedio, saldo_valor = v_res.saldo_valor,
        ajuste_valor = v_res.ajuste_valor,
        tipo_sunat = coalesce(m.tipo_sunat, privado.tipo_sunat_stock_erp(m.tipo, m.variacion))
      where m.id = v_mov.id;
      id := v_mov.id;
      antes := jsonb_build_object('costo_unitario', v_mov.costo_unitario, 'costo_total', v_mov.costo_total,
        'saldo_cantidad', v_mov.saldo_cantidad, 'costo_promedio', v_mov.costo_promedio, 'saldo_valor', v_mov.saldo_valor,
        'ajuste_valor', v_mov.ajuste_valor);
      despues := jsonb_build_object('costo_unitario', v_res.costo_unitario, 'costo_total', v_res.costo_total,
        'saldo_cantidad', v_res.saldo_cantidad, 'costo_promedio', v_res.costo_promedio, 'saldo_valor', v_res.saldo_valor,
        'ajuste_valor', v_res.ajuste_valor);
      return next;
    end if;
    v_cantidad := v_res.saldo_cantidad;
    v_valor := v_res.saldo_valor;
    v_promedio := v_res.costo_promedio;
  end loop;

  update public.saldos_stock_erp s set cantidad = v_cantidad, valor = v_valor, costo_promedio = v_promedio,
    actualizado = now()
  where s.producto_id = p_producto and s.almacen = p_almacen;
end $$;

-- public.diagnostico_inventario_erp: última versión en 20261207011100_inventario_valorizado.sql; el valor de los movimientos descuenta ajuste_valor.
create or replace function public.diagnostico_inventario_erp() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return (
    with sumas as (
      select m.producto_id, m.almacen, sum(m.variacion) as cantidad,
        sum(case when m.variacion > 0 then m.costo_total else -m.costo_total end) - sum(m.ajuste_valor) as valor
      from public.movimientos_stock_erp m group by m.producto_id, m.almacen
    ),
    diferencias as (
      select coalesce(s.producto_id, x.producto_id) as producto_id, coalesce(s.almacen, x.almacen) as almacen,
        coalesce(s.cantidad, 0) as movimientos, coalesce(x.cantidad, 0) as saldo,
        coalesce(s.valor, 0) as valor_movimientos, coalesce(x.valor, 0) as valor_saldo
      from sumas s full join public.saldos_stock_erp x on x.producto_id = s.producto_id and x.almacen = s.almacen
    ),
    sin_costo as (
      select p.legacy_id, p.nombre from public.productos p
      where p.tipo = 'almacenable' and coalesce(p.costo, 0) = 0
        and exists (select 1 from public.saldos_stock_erp s where s.producto_id = p.legacy_id and s.cantidad <> 0)
    ),
    inventario as (
      select coalesce(sum(i.valor), 0) as valor
      from privado.inventario_valorizado_erp((now() at time zone 'America/Lima')::date) i
    )
    select jsonb_build_object(
      'stock_cuadra', not exists (select 1 from diferencias where movimientos <> saldo),
      'valor_cuadra', not exists (select 1 from diferencias where valor_movimientos <> valor_saldo),
      'inventario_cuadra', (select valor from inventario) = (select coalesce(sum(valor), 0) from public.saldos_stock_erp),
      'inventario_valor', (select valor from inventario),
      'movimientos_sin_costo', (select count(*) from public.movimientos_stock_erp where costo_unitario is null),
      'lineas_venta_sin_costo', (select count(*) from public.costos_venta_erp c
        join public.ventas_taller v on v.id = c.venta_id
        where c.costo_unitario is null and v.anulada is null),
      'productos_sin_costo', (select count(*) from sin_costo),
      'productos_sin_costo_muestra', coalesce((select jsonb_agg(jsonb_build_object('id', legacy_id, 'nombre', nombre)
        order by nombre) from (select * from sin_costo order by nombre limit 20) t), '[]'::jsonb),
      'saldo_inicial', (select count(*) from public.movimientos_stock_erp where tipo = 'saldo_inicial')
    )
  );
end $$;

revoke all on function privado.valorizar_stock_erp(numeric, numeric, numeric, numeric, numeric),
  privado.registrar_movimiento_stock_erp(text, text, numeric, text, uuid, numeric, uuid),
  privado.recalcular_kardex_erp(text, text, timestamptz, boolean),
  public.diagnostico_inventario_erp()
  from public, anon, authenticated, service_role;
grant execute on function public.diagnostico_inventario_erp() to authenticated;
