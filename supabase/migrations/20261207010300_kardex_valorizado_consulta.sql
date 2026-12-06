-- PT-01.4 · Kardex valorizado en pantalla: saldo inicial del periodo, movimientos con su documento de
-- origen y saldo final, en cantidad y en soles. Muestra costos: solo administración.

-- Documento de origen de un movimiento, con el tipo de comprobante de la Tabla 10 de SUNAT
-- (01 factura, 03 boleta, 00 otros). Las partes siguientes agregan transferencias y conteos.
create function privado.documento_movimiento_erp(p_tipo text, p_referencia uuid)
returns table(tipo_doc text, serie text, numero text, etiqueta text)
language plpgsql stable set search_path = '' as $$
declare
  v_compra public.compras_erp;
  v_venta public.ventas_taller;
  v_cpe public.cpe_ventas_erp;
begin
  if p_tipo = 'compra' then
    select * into v_compra from public.compras_erp c where c.id = p_referencia;
    if found then
      if v_compra.referencia_proveedor ~ '^[A-Z0-9]{4}-[0-9]{1,8}$' then
        tipo_doc := '01';
        serie := split_part(v_compra.referencia_proveedor, '-', 1);
        numero := split_part(v_compra.referencia_proveedor, '-', 2);
      else
        tipo_doc := '00'; serie := 'OC'; numero := v_compra.numero::text;
      end if;
      etiqueta := concat_ws(' · ', 'OC-' || v_compra.numero, v_compra.referencia_proveedor);
      return next; return;
    end if;
  elsif p_tipo in ('venta', 'devolucion') then
    select * into v_venta from public.ventas_taller v where v.id = p_referencia;
    if found then
      select * into v_cpe from public.cpe_ventas_erp c where c.venta_id = p_referencia;
      if found then
        tipo_doc := case v_cpe.tipo when 'factura' then '01' else '03' end;
        serie := v_cpe.serie; numero := v_cpe.numero::text;
        etiqueta := v_cpe.serie || '-' || v_cpe.numero;
      else
        tipo_doc := '00'; serie := 'NV'; numero := v_venta.numero::text;
        etiqueta := 'NV-' || v_venta.numero;
      end if;
      if p_tipo = 'devolucion' then etiqueta := 'Devolución de ' || etiqueta; end if;
      return next; return;
    end if;
  elsif p_tipo = 'saldo_inicial' then
    tipo_doc := '00'; serie := 'SI'; etiqueta := 'Saldo importado';
    return next; return;
  elsif p_tipo = 'ajuste' then
    tipo_doc := '00'; serie := 'AJ'; etiqueta := 'Ajuste manual';
    return next; return;
  end if;
  tipo_doc := '00'; etiqueta := p_tipo;
  return next;
end $$;

create function public.kardex_valorizado_erp(p_producto text, p_almacen text, p_desde date, p_hasta date)
returns table(
  orden integer, fila text, id uuid, fecha timestamptz, tipo text, tipo_sunat text,
  documento_tipo text, documento_serie text, documento_numero text, documento text, referencia uuid,
  entrada numeric, salida numeric, costo_unitario numeric, costo_total numeric,
  saldo_cantidad numeric, costo_promedio numeric, saldo_valor numeric
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_desde timestamptz;
  v_hasta timestamptz;
  v_cantidad numeric := 0;
  v_promedio numeric := 0;
  v_valor numeric := 0;
  v_orden integer := 0;
  v_mov record;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_desde is null or p_hasta is null or not isfinite(p_desde) or not isfinite(p_hasta) then
    raise exception 'Indica la fecha inicial y final del periodo' using errcode = '22023';
  end if;
  if p_desde > p_hasta then
    raise exception 'La fecha inicial debe ser anterior o igual a la final' using errcode = '22023';
  end if;
  if p_hasta - p_desde > 3660 then
    raise exception 'El periodo no puede superar diez años' using errcode = '22023';
  end if;
  if not exists (select 1 from public.productos p where p.legacy_id = p_producto) then
    raise exception 'Elige un repuesto del catálogo' using errcode = '22023';
  end if;
  if coalesce(length(btrim(p_almacen)), 0) not between 1 and 150 then
    raise exception 'Elige un almacén' using errcode = '22023';
  end if;

  v_desde := p_desde::timestamp at time zone 'America/Lima';
  v_hasta := (p_hasta + 1)::timestamp at time zone 'America/Lima';

  select m.saldo_cantidad, m.costo_promedio, m.saldo_valor into v_cantidad, v_promedio, v_valor
  from public.movimientos_stock_erp m
  where m.producto_id = p_producto and m.almacen = p_almacen and m.fecha < v_desde
  order by m.fecha desc, m.secuencia desc limit 1;
  if not found then
    v_cantidad := 0; v_promedio := 0; v_valor := 0;
  end if;

  orden := v_orden; fila := 'inicial'; fecha := v_desde; saldo_cantidad := v_cantidad;
  costo_promedio := v_promedio; saldo_valor := v_valor;
  return next;

  for v_mov in
    select m.* from public.movimientos_stock_erp m
    where m.producto_id = p_producto and m.almacen = p_almacen and m.fecha >= v_desde and m.fecha < v_hasta
    order by m.fecha, m.secuencia
  loop
    v_orden := v_orden + 1;
    orden := v_orden; fila := 'movimiento'; id := v_mov.id; fecha := v_mov.fecha; tipo := v_mov.tipo;
    tipo_sunat := v_mov.tipo_sunat; referencia := v_mov.referencia;
    select d.tipo_doc, d.serie, d.numero, d.etiqueta into documento_tipo, documento_serie, documento_numero, documento
    from privado.documento_movimiento_erp(v_mov.tipo, v_mov.referencia) d;
    entrada := case when v_mov.variacion > 0 then v_mov.variacion end;
    salida := case when v_mov.variacion < 0 then -v_mov.variacion end;
    costo_unitario := v_mov.costo_unitario; costo_total := v_mov.costo_total;
    saldo_cantidad := v_mov.saldo_cantidad; costo_promedio := v_mov.costo_promedio; saldo_valor := v_mov.saldo_valor;
    v_cantidad := v_mov.saldo_cantidad; v_promedio := v_mov.costo_promedio; v_valor := v_mov.saldo_valor;
    return next;
  end loop;

  orden := v_orden + 1; fila := 'final'; id := null; fecha := v_hasta; tipo := null; tipo_sunat := null;
  documento_tipo := null; documento_serie := null; documento_numero := null; documento := null; referencia := null;
  entrada := null; salida := null; costo_unitario := null; costo_total := null;
  saldo_cantidad := v_cantidad; costo_promedio := v_promedio; saldo_valor := v_valor;
  return next;
end $$;

revoke all on function privado.documento_movimiento_erp(text, uuid),
  public.kardex_valorizado_erp(text, text, date, date)
  from public, anon, authenticated, service_role;
grant execute on function public.kardex_valorizado_erp(text, text, date, date) to authenticated;
