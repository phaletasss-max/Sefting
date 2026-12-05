-- PT-01.5 · Movimientos con fecha anterior.
-- Un movimiento registrado con fecha anterior al último del mismo repuesto y almacén se ubica en su
-- fecha y se recalculan en orden los saldos, promedios y costos posteriores (también el costo de las
-- líneas de venta afectadas). Cada cambio queda en auditoría con el motivo. Solo administración.

-- Mueve a p_fecha los movimientos de un documento y recalcula el kardex desde ahí.
-- Devuelve cuántos movimientos posteriores cambiaron de costo o saldo.
create function privado.fechar_movimientos_erp(
  p_tipo text, p_referencia uuid, p_fecha timestamptz, p_motivo text
) returns integer language plpgsql set search_path = '' as $$
declare
  v_mov public.movimientos_stock_erp;
  v_par record;
  v_cambio record;
  v_ids uuid[] := '{}';
  v_total integer := 0;
begin
  perform pg_advisory_xact_lock_shared(202611300002);
  for v_par in
    select m.producto_id, m.almacen, min(m.fecha) as desde from public.movimientos_stock_erp m
    where m.tipo = p_tipo and m.referencia = p_referencia
    group by m.producto_id, m.almacen order by m.producto_id collate "C", m.almacen collate "C"
  loop
    perform 1 from public.saldos_stock_erp s
    where s.producto_id = v_par.producto_id and s.almacen = v_par.almacen for update;
  end loop;

  for v_mov in select * from public.movimientos_stock_erp m
    where m.tipo = p_tipo and m.referencia = p_referencia and m.fecha <> p_fecha for update
  loop
    update public.movimientos_stock_erp set fecha = p_fecha where id = v_mov.id;
    insert into public.auditoria (actor_id, tabla, registro_id, operacion, antes, despues)
    values (auth.uid(), 'movimientos_stock_erp', v_mov.id, 'FECHA',
      jsonb_build_object('fecha', v_mov.fecha),
      jsonb_build_object('fecha', p_fecha, 'motivo', p_motivo));
  end loop;

  for v_par in
    select m.producto_id, m.almacen from public.movimientos_stock_erp m
    where m.tipo = p_tipo and m.referencia = p_referencia
    group by m.producto_id, m.almacen order by m.producto_id collate "C", m.almacen collate "C"
  loop
    for v_cambio in
      select * from privado.recalcular_kardex_erp(v_par.producto_id, v_par.almacen, p_fecha, true)
    loop
      insert into public.auditoria (actor_id, tabla, registro_id, operacion, antes, despues)
      values (auth.uid(), 'movimientos_stock_erp', v_cambio.id, 'RECALCULO', v_cambio.antes,
        v_cambio.despues || jsonb_build_object('motivo', p_motivo, 'documento', p_referencia));
      v_ids := v_ids || v_cambio.id;
      v_total := v_total + 1;
    end loop;
  end loop;

  -- Las ventas posteriores salieron a otro promedio: su costo se actualiza (auditado por trigger).
  update public.costos_venta_erp c set costo_unitario = x.costo,
    costo_total = round(i.cantidad * x.costo, 2), actualizado = now()
  from public.movimientos_stock_erp m
  join public.ventas_taller_items i on i.venta_id = m.referencia and i.producto_id = m.producto_id
    and i.almacen = m.almacen
  cross join lateral (select privado.costo_salida_venta_erp(i.venta_id, i.producto_id, i.almacen) as costo) x
  where m.id = any(v_ids) and m.tipo = 'venta' and c.id = i.id and x.costo is not null
    and (c.costo_unitario is distinct from x.costo or c.costo_total is distinct from round(i.cantidad * x.costo, 2));
  return v_total;
end $$;

-- Recepción de una compra con la fecha real de ingreso, anterior a hoy.
create function public.recibir_compra_con_fecha_erp(
  p_compra uuid, p_referencia text, p_vence date, p_fecha date, p_motivo text
) returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_compra public.compras_erp;
  v_hoy date := (now() at time zone 'America/Lima')::date;
  v_fecha timestamptz;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_cambios integer;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_fecha is null or not isfinite(p_fecha) or p_fecha >= v_hoy then
    raise exception 'La fecha de recepción debe ser anterior a hoy' using errcode = '22023';
  end if;
  if p_fecha < v_hoy - 366 then
    raise exception 'La fecha de recepción no puede tener más de un año' using errcode = '22023';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe por qué se registra con fecha anterior' using errcode = '22023';
  end if;
  v_fecha := (p_fecha + time '12:00') at time zone 'America/Lima';

  select * into v_compra from public.compras_erp where id = p_compra for update;
  if not found then
    raise exception 'Orden no encontrada' using errcode = '22023';
  end if;
  if v_compra.recibida_en is not null and v_compra.recibida_en <> v_fecha then
    raise exception 'La orden ya se recibió' using errcode = '22023';
  end if;
  perform public.recibir_compra_erp(p_compra, p_referencia, p_vence);
  update public.compras_erp set recibida_en = v_fecha where id = p_compra and recibida_en <> v_fecha;
  v_cambios := privado.fechar_movimientos_erp('compra', p_compra, v_fecha, v_motivo);
  return v_cambios;
end $$;

revoke all on function privado.fechar_movimientos_erp(text, uuid, timestamptz, text),
  public.recibir_compra_con_fecha_erp(uuid, text, date, date, text)
  from public, anon, authenticated, service_role;
grant execute on function public.recibir_compra_con_fecha_erp(uuid, text, date, date, text) to authenticated;
