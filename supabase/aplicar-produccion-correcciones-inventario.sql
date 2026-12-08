-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (4 archivos)
-- 20261208210000_existencias_rol_almacen.sql … 20261208210300_exportar_existencias_disponible.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.registrar_accion_cuenta_erp(uuid,text)') is not null) then
    raise exception 'Falta una migración anterior (20261207103900_cuentas_y_verificacion). Aplica primero las migraciones previas.';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'existencias_disponibles_erp' and strpos(p.prosrc, 'inventario.ver') > 0) then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261208210000_existencias_rol_almacen.sql
-- ---------------------------------------------------------------------

-- Corrección · El rol de almacén ve vacía la pantalla de Existencias.
--
-- PT-31.1 (20261207100300_rol_almacen.sql) pasó las lecturas de stock a la acción inventario.ver,
-- pero existencias_disponibles_erp (la consulta de la pantalla de Existencias, PT-04.3) quedó con
-- la lista fija admin, vendedor y caja: el almacenero entraba y no veía ningún repuesto.
-- Ahora pasa también quien tiene inventario.ver, como privado.buscar_stock_erp, y conserva los
-- roles de siempre. Mecánico sigue sin filas. La función no devuelve costos ni precios.

-- public.existencias_disponibles_erp: última versión en 20261207090200_stock_disponible.sql; solo cambia la verificación de rol.
create or replace function public.existencias_disponibles_erp(p_termino text, p_pagina integer)
returns table(producto_id text, nombre text, categoria text, marca text, unidad text,
  fisico numeric, reservado numeric, disponible numeric)
language sql stable security definer set search_path = '' as $$
  select p.legacy_id, p.nombre, p.categoria, p.marca, p.unidad, x.fisico, x.reservado, x.fisico - x.reservado
  from public.productos p
  cross join lateral (
    select coalesce((select sum(s.cantidad) from public.saldos_stock_erp s
        where s.producto_id = p.legacy_id and s.almacen in (select a.id from privado.almacenes_stock_erp() a)), 0)
        as fisico,
      coalesce((select sum(r.cantidad - r.consumida) from public.reservas_stock_erp r
        where r.producto_id = p.legacy_id and r.estado = 'activa'), 0) as reservado
  ) x
  where ((select privado.rol_sistema()) in ('admin', 'vendedor', 'caja') or (select privado.puede('inventario.ver')))
    and p.tipo = 'almacenable' and length(trim(p.nombre)) > 0
    and coalesce(length(p_termino), 0) <= 80
    and (coalesce(trim(p_termino), '') = ''
      or strpos(lower(p.legacy_id), lower(trim(p_termino))) > 0
      or strpos(lower(p.nombre), lower(trim(p_termino))) > 0
      or strpos(lower(p.marca), lower(trim(p_termino))) > 0)
  order by p.nombre, p.legacy_id
  limit 26 offset ((greatest(1, least(coalesce(p_pagina, 1), 1000)) - 1) * 25);
$$;

revoke all on function public.existencias_disponibles_erp(text, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.existencias_disponibles_erp(text, integer) to authenticated;

-- ---------------------------------------------------------------------
-- 20261208210100_costo_promedio_saldo_negativo.sql
-- ---------------------------------------------------------------------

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

-- ---------------------------------------------------------------------
-- 20261208210200_motivo_ajuste_stock.sql
-- ---------------------------------------------------------------------

-- Corrección · El ajuste manual de stock exige un motivo.
--
-- ajustar_stock_erp movía el kardex sin decir por qué. Ahora recibe p_motivo (de 5 a 240
-- caracteres sin contar espacios al inicio y al final) y lo guarda en la nota del movimiento.
-- PostgREST resuelve la función por el nombre de sus argumentos: se borra la firma anterior para
-- que no quede una forma de ajustar sin motivo, y la nueva conserva los permisos de la anterior.
-- Firma nueva: (uuid, text, text, numeric, text). No coincide con la función sobrante
-- public.ajustar_stock_erp(uuid, numeric, text) que producción conserva de una rama abandonada;
-- esta migración no la toca.

drop function if exists public.ajustar_stock_erp(uuid, text, text, numeric);

-- public.ajustar_stock_erp: última versión en 20261207100000_permisos_por_accion.sql; agrega el motivo obligatorio.
create function public.ajustar_stock_erp(
  p_id uuid, p_producto text, p_almacen text, p_delta numeric, p_motivo text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  existente public.movimientos_stock_erp;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_movimiento uuid;
begin
  perform privado.exigir_permiso('stock.ajustar');
  if p_id is null then raise exception 'Movimiento de stock inválido' using errcode = '22023'; end if;
  if length(v_motivo) not between 5 and 240 then
    raise exception 'Escribe el motivo del ajuste (de 5 a 240 caracteres)' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ajuste-stock:' || p_id::text, 0));
  select * into existente from public.movimientos_stock_erp where tipo = 'ajuste' and referencia = p_id;
  if found then
    if existente.producto_id = p_producto and existente.almacen = p_almacen
      and existente.variacion = p_delta and existente.registrado_por = auth.uid() then
      return existente.id;
    end if;
    raise exception 'La referencia corresponde a otro ajuste' using errcode = '22023';
  end if;
  v_movimiento := privado.mover_stock_erp(p_producto, p_almacen, p_delta, 'ajuste', p_id);
  update public.movimientos_stock_erp set nota = v_motivo where id = v_movimiento;
  return v_movimiento;
end $$;

revoke all on function public.ajustar_stock_erp(uuid, text, text, numeric, text)
  from public, anon, service_role;
grant execute on function public.ajustar_stock_erp(uuid, text, text, numeric, text) to authenticated;

-- ---------------------------------------------------------------------
-- 20261208210300_exportar_existencias_disponible.sql
-- ---------------------------------------------------------------------

-- Corrección · El Excel de existencias trae físico, reservado y disponible, como la pantalla.
--
-- exportar_existencias_erp devolvía una sola cantidad, calculada con existencias más
-- stock_operativo_saldos: las tablas de antes del kardex, que desde PT-01.2 (saldo inicial) ya no
-- se actualizan. La pantalla de Existencias (existencias_disponibles_erp) lee saldos_stock_erp en
-- los almacenes operativos y resta lo reservado. Ahora el Excel usa ese mismo cálculo y la misma
-- búsqueda (código, nombre o marca), y devuelve las tres columnas. Cambia el tipo de retorno: se
-- recrea. Conserva el permiso inventario.ver (incluye al rol de almacén), el límite de 80
-- caracteres en la búsqueda y el tope de 20 001 filas.

drop function if exists public.exportar_existencias_erp(text);

-- public.exportar_existencias_erp: última versión en 20261207100300_rol_almacen.sql; cambian la fuente y las columnas.
create function public.exportar_existencias_erp(p_termino text)
returns table(codigo text, nombre text, categoria text, marca text, unidad text,
  fisico numeric, reservado numeric, disponible numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform privado.exigir_permiso('inventario.ver');
  if coalesce(length(p_termino), 0) > 80 then
    raise exception 'La búsqueda tiene hasta 80 caracteres' using errcode = '22023';
  end if;
  return query
  -- Mismo cálculo que public.existencias_disponibles_erp (20261208210000), sin paginar.
  select p.legacy_id, p.nombre, p.categoria, p.marca, p.unidad, x.fisico, x.reservado, x.fisico - x.reservado
  from public.productos p
  cross join lateral (
    select coalesce((select sum(s.cantidad) from public.saldos_stock_erp s
        where s.producto_id = p.legacy_id and s.almacen in (select a.id from privado.almacenes_stock_erp() a)), 0)
        as fisico,
      coalesce((select sum(r.cantidad - r.consumida) from public.reservas_stock_erp r
        where r.producto_id = p.legacy_id and r.estado = 'activa'), 0) as reservado
  ) x
  where p.tipo = 'almacenable' and length(trim(p.nombre)) > 0
    and (coalesce(trim(p_termino), '') = ''
      or strpos(lower(p.legacy_id), lower(trim(p_termino))) > 0
      or strpos(lower(p.nombre), lower(trim(p_termino))) > 0
      or strpos(lower(p.marca), lower(trim(p_termino))) > 0)
  order by p.nombre, p.legacy_id
  limit 20001;
end $$;

revoke all on function public.exportar_existencias_erp(text) from public, anon, service_role;
grant execute on function public.exportar_existencias_erp(text) to authenticated;

-- ---------------------------------------------------------------------
-- Registro en el historial de migraciones de Supabase (si existe)
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then
    return;
  end if;
  create temp table _migraciones_sefting (v text, n text) on commit drop;
  insert into _migraciones_sefting values
      ('20261208210000','existencias_rol_almacen'),
      ('20261208210100','costo_promedio_saldo_negativo'),
      ('20261208210200','motivo_ajuste_stock'),
      ('20261208210300','exportar_existencias_disponible');
  if exists (select 1 from information_schema.columns
             where table_schema = 'supabase_migrations'
               and table_name = 'schema_migrations' and column_name = 'name') then
    execute 'insert into supabase_migrations.schema_migrations (version, name)
             select v, n from _migraciones_sefting m
             where not exists (select 1 from supabase_migrations.schema_migrations s where s.version = m.v)';
  else
    execute 'insert into supabase_migrations.schema_migrations (version)
             select v from _migraciones_sefting m
             where not exists (select 1 from supabase_migrations.schema_migrations s where s.version = m.v)';
  end if;
end $$;

commit;
