-- Une PT-10.4 (Yape y Plin separados) con PT-28.1 y PT-28.3 (adelantos y cobros en dólares).
--   · Los adelantos y los cobros en dólares solo aceptaban 'billetera'. Ahora aceptan 'yape' y
--     'plin' con su número de operación, como registrar_cobro_taller desde 20261207070200.
--   · Las dos funciones son las de 20261207080000 y 20261207080400; solo cambia la lista de
--     medios y se agrega la validación del número de operación.

alter table public.adelantos_erp drop constraint adelantos_erp_medio_check;
alter table public.adelantos_erp add constraint adelantos_erp_medio_check
  check (medio in ('efectivo', 'tarjeta', 'transferencia', 'billetera', 'yape', 'plin'));

create or replace function public.registrar_adelanto(
  p_id uuid, p_origen text, p_documento uuid, p_importe numeric, p_medio text, p_referencia text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_existente public.adelantos_erp;
  v_referencia text := nullif(btrim(coalesce(p_referencia, '')), '');
  v_cotizacion public.cotizaciones_erp;
  v_orden public.ordenes_trabajo;
  v_visita public.visitas;
  v_cliente uuid;
  v_nombre text;
  v_documento text;
  v_tope numeric;
  v_pendiente numeric;
  v_turno uuid;
  v_movimiento uuid;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or p_documento is null or coalesce(p_origen, '') not in ('cotizacion','orden') then
    raise exception 'Elige la cotización aprobada o la orden de trabajo del adelanto' using errcode = '22023';
  end if;
  if p_importe is null or p_importe not between 0.01 and 9999999999.99 or scale(p_importe) > 2 then
    raise exception 'El importe del adelanto debe ser mayor que cero y tener hasta 2 decimales' using errcode = '22023';
  end if;
  if coalesce(p_medio, '') not in ('efectivo','tarjeta','transferencia','billetera','yape','plin') then
    raise exception 'Elige el medio de pago del adelanto' using errcode = '22023';
  end if;
  if p_medio in ('yape', 'plin') and (v_referencia is null or v_referencia !~ '^[A-Za-z0-9-]{3,40}$') then
    raise exception 'Escribe el número de operación de %', case p_medio when 'yape' then 'Yape' else 'Plin' end using errcode = '22023';
  end if;
  if length(v_referencia) > 100 then
    raise exception 'La referencia admite hasta 100 caracteres' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('sefting.adelanto:' || p_id::text, 0));
  select * into v_existente from public.adelantos_erp where id = p_id;
  if found then
    if v_existente.registrado_por = auth.uid() and v_existente.importe = p_importe
      and v_existente.medio = p_medio and v_existente.referencia is not distinct from v_referencia
      and ((p_origen = 'cotizacion' and p_documento = v_existente.cotizacion_id)
        or (p_origen = 'orden' and p_documento = v_existente.orden_id)) then
      return p_id;
    end if;
    raise exception 'El identificador ya corresponde a otro adelanto' using errcode = '22023';
  end if;

  if p_origen = 'cotizacion' then
    v_visita := privado.bloquear_visita_cotizacion(p_documento);
    select * into v_cotizacion from public.cotizaciones_erp where id = p_documento for update;
    if not found then
      raise exception 'Cotización no encontrada' using errcode = '22023';
    end if;
    if v_cotizacion.estado <> 'aprobada' then
      raise exception 'Solo se registran adelantos de cotizaciones aprobadas; si ya es venta, registra el cobro en la venta'
        using errcode = '22023';
    end if;
    v_tope := v_cotizacion.total;
    v_documento := v_cotizacion.codigo || ' v' || v_cotizacion.version;
    v_cliente := v_cotizacion.cliente_id;
    v_nombre := coalesce((select c.nombre from public.clientes c where c.id = v_cotizacion.cliente_id),
      v_cotizacion.cliente_libre);
  else
    select * into v_orden from public.ordenes_trabajo where id = p_documento;
    if not found then
      raise exception 'Orden de trabajo no encontrada' using errcode = '22023';
    end if;
    select * into strict v_visita from public.visitas where id = v_orden.visita_id for no key update;
    if v_orden.estado in ('cancelado','entregado') or v_visita.salida is not null then
      raise exception 'La orden de trabajo está cerrada; no admite adelantos' using errcode = '22023';
    end if;
    if v_visita.cotizacion_aprobada_id is not null then
      select total into v_tope from public.cotizaciones_erp where id = v_visita.cotizacion_aprobada_id;
    elsif v_visita.estado in ('aprobado','en_proceso','listo','entregado') then
      select total into v_tope from public.cotizaciones where visita_id = v_visita.id and rechazada is null;
    end if;
    if coalesce(v_tope, 0) <= 0 then
      raise exception 'La orden de trabajo aún no tiene una cotización aprobada; registra el adelanto cuando el cliente la apruebe'
        using errcode = '22023';
    end if;
    v_documento := v_orden.codigo;
    v_cliente := v_visita.cliente_id;
    select c.nombre into v_nombre from public.clientes c where c.id = v_visita.cliente_id;
  end if;

  if v_visita.id is not null and exists (
    select 1 from public.ventas_taller where visita_id = v_visita.id and anulada is null
  ) or (p_origen = 'cotizacion' and exists (
    select 1 from public.ventas_taller where cotizacion_id = p_documento and anulada is null
  )) then
    raise exception 'Ya existe la venta: registra el cobro en la venta' using errcode = '22023';
  end if;

  select coalesce(sum(privado.disponible_adelanto(a.id)), 0) into v_pendiente
  from public.adelantos_erp a
  where a.liberado is null
    and ((v_visita.id is not null and a.visita_id = v_visita.id)
      or (p_origen = 'cotizacion' and a.cotizacion_id = p_documento));
  if v_pendiente + p_importe > v_tope then
    raise exception 'Los adelantos superarían el total aprobado (S/ %). Disponible para adelantos: S/ %',
      to_char(v_tope, 'FM999999990.00'), to_char(greatest(v_tope - v_pendiente, 0), 'FM999999990.00')
      using errcode = '22023';
  end if;

  perform privado.bloquear_caja(auth.uid());
  select id into v_turno from public.caja_turnos where operador_id = auth.uid() and cerrada is null;
  if p_medio = 'efectivo' then
    if v_turno is null then
      raise exception 'Abre tu turno de caja para cobrar un adelanto en efectivo' using errcode = '22023';
    end if;
    v_movimiento := public.registrar_movimiento_caja(gen_random_uuid(), v_turno, 'ingreso', p_importe,
      'Adelanto ' || v_documento);
  end if;

  insert into public.adelantos_erp (
    id, cotizacion_id, orden_id, visita_id, cliente_id, cliente, documento, importe, medio, referencia,
    registrado_por, turno_caja_id, movimiento_caja_id
  ) values (
    p_id, v_cotizacion.id, v_orden.id, v_visita.id, v_cliente,
    left(coalesce(v_nombre, 'Cliente sin nombre'), 120), v_documento, p_importe, p_medio, v_referencia,
    auth.uid(), v_turno, v_movimiento
  );
  return p_id;
end $$;

create or replace function public.registrar_cobro_moneda(
  p_id uuid, p_venta uuid, p_moneda text, p_importe numeric, p_medio text, p_referencia text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_venta public.ventas_taller;
  v_cobro public.ventas_taller_cobros;
  v_tc public.tipos_cambio_erp;
  v_referencia text := nullif(btrim(coalesce(p_referencia, '')), '');
  v_cobrado numeric;
  v_aplicado_total numeric;
  v_saldo_pen numeric;
  v_saldo_moneda numeric;
  v_aplicado numeric;
  v_importe numeric;
  v_recibido numeric;
  v_diferencia numeric;
  v_turno uuid;
  v_movimiento uuid;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or coalesce(p_moneda, '') not in ('PEN','USD') then
    raise exception 'Elige la moneda del cobro' using errcode = '22023';
  end if;
  if p_importe is null or p_importe not between 0.01 and 9999999999.99 or scale(p_importe) > 2 then
    raise exception 'El importe debe ser mayor que cero y tener hasta 2 decimales' using errcode = '22023';
  end if;
  if coalesce(p_medio, '') not in ('efectivo','tarjeta','transferencia','billetera','yape','plin') then
    raise exception 'Elige el medio de cobro' using errcode = '22023';
  end if;
  if p_medio in ('yape', 'plin') and (v_referencia is null or v_referencia !~ '^[A-Za-z0-9-]{3,40}$') then
    raise exception 'Escribe el número de operación de %', case p_medio when 'yape' then 'Yape' else 'Plin' end using errcode = '22023';
  end if;
  if length(v_referencia) > 100 then
    raise exception 'La referencia admite hasta 100 caracteres' using errcode = '22023';
  end if;

  select * into v_venta from public.ventas_taller where id = p_venta for update;
  if not found then
    raise exception 'Venta no encontrada' using errcode = '22023';
  end if;
  select * into v_cobro from public.ventas_taller_cobros where id = p_id;
  if found then
    if v_cobro.venta_id = p_venta and v_cobro.moneda = p_moneda and v_cobro.importe_moneda = p_importe
      and v_cobro.medio = p_medio and v_cobro.registrado_por = auth.uid()
      and v_cobro.referencia is not distinct from v_referencia then
      return p_id;
    end if;
    raise exception 'El identificador ya corresponde a otro cobro' using errcode = '22023';
  end if;
  if v_venta.anulada is not null then
    raise exception 'La venta está anulada' using errcode = '22023';
  end if;
  if v_venta.moneda = 'PEN' and p_moneda = 'PEN' then
    raise exception 'La venta está en soles: usa el cobro normal' using errcode = '22023';
  end if;

  v_tc := privado.tipo_cambio_dia((now() at time zone 'America/Lima')::date);
  select coalesce(sum(importe), 0), coalesce(sum(aplicado_moneda), 0) into v_cobrado, v_aplicado_total
  from public.ventas_taller_cobros where venta_id = p_venta;
  v_saldo_pen := v_venta.total - v_cobrado;
  if v_saldo_pen <= 0 then
    raise exception 'La venta no tiene saldo pendiente' using errcode = '22023';
  end if;

  if v_venta.moneda = 'PEN' then
    -- Venta en soles cobrada en dólares: se convierte con el tipo de cambio del día.
    v_importe := round(p_importe * v_tc.venta, 2);
    v_recibido := v_importe;
    v_aplicado := null;
    if v_importe > v_saldo_pen then
      raise exception 'El cobro (S/ %) excede el saldo de S/ %', to_char(v_importe, 'FM999999990.00'),
        to_char(v_saldo_pen, 'FM999999990.00') using errcode = '22023';
    end if;
  else
    v_saldo_moneda := v_venta.total_moneda - v_aplicado_total;
    if p_moneda = 'USD' then
      v_aplicado := p_importe;
      v_recibido := round(p_importe * v_tc.venta, 2);
    else
      v_aplicado := round(p_importe / v_tc.venta, 2);
      v_recibido := p_importe;
    end if;
    if v_aplicado > v_saldo_moneda then
      raise exception 'El cobro (US$ %) excede el saldo de US$ %', to_char(v_aplicado, 'FM999999990.00'),
        to_char(v_saldo_moneda, 'FM999999990.00') using errcode = '22023';
    end if;
    if v_aplicado <= 0 then
      raise exception 'El cobro es menor que un centavo de dólar' using errcode = '22023';
    end if;
    -- Valor en libros: lo que la deuda valía en soles al tipo de cambio de la venta.
    v_importe := case when v_aplicado = v_saldo_moneda then v_saldo_pen
      else least(round(v_aplicado * v_venta.tipo_cambio, 2), v_saldo_pen) end;
  end if;
  v_diferencia := v_recibido - v_importe;

  if p_medio = 'efectivo' and v_diferencia <> 0 then
    perform privado.bloquear_caja(auth.uid());
    select id into v_turno from public.caja_turnos where operador_id = auth.uid() and cerrada is null;
    if v_turno is not null then
      v_movimiento := public.registrar_movimiento_caja(gen_random_uuid(), v_turno,
        case when v_diferencia > 0 then 'ingreso' else 'retiro' end, abs(v_diferencia),
        'Diferencia de cambio NV-' || v_venta.numero);
    end if;
  end if;

  insert into public.ventas_taller_cobros (
    id, venta_id, importe, medio, referencia, registrado_por, moneda, importe_moneda, tipo_cambio,
    fuente_tipo_cambio, aplicado_moneda, recibido_pen, diferencia_cambio, movimiento_diferencia_id
  ) values (
    p_id, p_venta, v_importe, p_medio, v_referencia, auth.uid(), p_moneda, p_importe, v_tc.venta,
    v_tc.fuente, v_aplicado, v_recibido, v_diferencia, v_movimiento
  );
  return p_id;
end $$;

revoke all on function public.registrar_adelanto(uuid, text, uuid, numeric, text, text),
  public.registrar_cobro_moneda(uuid, uuid, text, numeric, text, text) from public, anon, service_role;
grant execute on function public.registrar_adelanto(uuid, text, uuid, numeric, text, text),
  public.registrar_cobro_moneda(uuid, uuid, text, numeric, text, text) to authenticated;
