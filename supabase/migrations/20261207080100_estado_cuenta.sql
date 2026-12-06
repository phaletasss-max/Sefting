-- PT-15.2 · Estado de cuenta del cliente calculado en la base, sin límite de registros.
--   · Ventas del cliente: las de sus visitas (taller) y las de mostrador a su nombre.
--   · Cargos: ventas, devoluciones de dinero y adelantos devueltos.
--     Abonos: cobros, anulaciones (con la nota de crédito aceptada si la hubo) y adelantos.
--   · Un adelanto del cliente se abona al recibirlo; su aplicación a una venta se lista sin
--     importe para no contarlo dos veces.
--   · saldo = saldo pendiente de sus ventas − saldo a favor (adelantos disponibles). La función
--     comprueba que la suma de movimientos cuadre con ese saldo y lo informa en «cuadra».

create function privado.movimientos_cuenta_cliente(p_cliente uuid)
returns table (
  fecha timestamptz, orden int, tipo text, documento text, venta_id uuid, cargo numeric, abono numeric,
  detalle text, id text
) language sql stable security definer set search_path = '' as $$
  with ventas as (
    select v.* from public.ventas_taller v
    left join public.visitas vi on vi.id = v.visita_id
    where coalesce(v.cliente_mostrador_id, vi.cliente_id) = p_cliente
  ),
  cobros as (
    select c.*, a.codigo as adelanto_codigo, a.cliente_id as adelanto_cliente
    from public.ventas_taller_cobros c
    left join public.adelantos_erp a on a.id = c.adelanto_id
    where c.venta_id in (select id from ventas)
  )
  select v.registrada, 1, 'venta', 'NV-' || v.numero, v.id, v.total, 0::numeric,
    coalesce(v.placa, 'Mostrador'), v.id::text
  from ventas v
  union all
  select v.anulada, 5, 'anulacion', 'NV-' || v.numero, v.id, 0, v.total,
    coalesce((select 'Nota de crédito ' || n.serie || '-' || n.numero from public.notas_credito_erp n
      where n.venta_id = v.id and n.estado = 'aceptado'), v.motivo_anulacion),
    v.id::text || '-anulacion'
  from ventas v where v.anulada is not null
  union all
  select c.registrado, 3,
    case when c.adelanto_id is not null and c.adelanto_cliente is not distinct from p_cliente
      then 'aplicacion' else 'cobro' end,
    'NV-' || v.numero, v.id, 0,
    case when c.adelanto_id is not null and c.adelanto_cliente is not distinct from p_cliente
      then 0 else c.importe end,
    case when c.adelanto_id is not null
      then c.adelanto_codigo || ' aplicado: S/ ' || to_char(c.importe, 'FM999999990.00')
      else c.medio || coalesce(' · ' || c.referencia, '') end,
    c.id::text
  from cobros c join ventas v on v.id = c.venta_id
  union all
  select d.registrada, 4, 'devolucion', 'NV-' || v.numero, v.id, d.importe, 0, d.motivo, d.id::text
  from public.devoluciones_mostrador d join ventas v on v.id = d.venta_id
  union all
  select a.registrado, 2, 'adelanto', a.codigo, null::uuid, 0, a.importe,
    a.documento || ' · ' || a.medio || coalesce(' · ' || a.referencia, ''), a.id::text
  from public.adelantos_erp a where a.cliente_id = p_cliente
  union all
  select a.liberado, 6, 'devolucion_adelanto', a.codigo, null::uuid, a.importe_devuelto, 0,
    a.motivo_liberacion, a.id::text || '-devolucion'
  from public.adelantos_erp a where a.cliente_id = p_cliente and a.destino = 'devolucion'
  union all
  -- Adelanto del cliente aplicado a la venta de otra persona (p. ej. tras una corrección).
  select c.registrado, 3, 'aplicacion_externa', a.codigo, c.venta_id, c.importe, 0,
    'Aplicado a NV-' || v.numero, c.id::text
  from public.ventas_taller_cobros c
  join public.adelantos_erp a on a.id = c.adelanto_id and a.cliente_id = p_cliente
  join public.ventas_taller v on v.id = c.venta_id
  where c.venta_id not in (select id from ventas);
$$;
revoke all on function privado.movimientos_cuenta_cliente(uuid) from public, anon, authenticated, service_role;

create function public.estado_cuenta_cliente(p_cliente uuid, p_desde date, p_hasta date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_cliente public.clientes;
  v_inicio timestamptz;
  v_fin timestamptz;
  v_resultado jsonb;
  v_saldo_ventas numeric;
  v_saldo_favor numeric;
  v_total numeric;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','vendedor','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_cliente from public.clientes where id = p_cliente;
  if not found then
    raise exception 'Cliente no encontrado' using errcode = '22023';
  end if;
  if p_desde is not null and p_hasta is not null and p_desde > p_hasta then
    raise exception 'La fecha inicial no puede ser posterior a la final' using errcode = '22023';
  end if;
  v_inicio := case when p_desde is not null then p_desde::timestamp at time zone 'America/Lima' end;
  v_fin := case when p_hasta is not null then (p_hasta + 1)::timestamp at time zone 'America/Lima' end;

  select coalesce(sum(case when v.anulada is null then v.total - coalesce(c.cobrado, 0) else 0 end), 0)
  into v_saldo_ventas
  from public.ventas_taller v
  left join public.visitas vi on vi.id = v.visita_id
  left join lateral (select sum(k.importe) as cobrado from public.ventas_taller_cobros k where k.venta_id = v.id) c on true
  where coalesce(v.cliente_mostrador_id, vi.cliente_id) = p_cliente;
  select coalesce(sum(privado.disponible_adelanto(a.id)), 0) into v_saldo_favor
  from public.adelantos_erp a where a.cliente_id = p_cliente and coalesce(a.destino, '') <> 'devolucion';
  select coalesce(sum(m.cargo - m.abono), 0) into v_total from privado.movimientos_cuenta_cliente(p_cliente) m;

  with m as (
    select * from privado.movimientos_cuenta_cliente(p_cliente)
  ), rango as (
    select * from m
    where (v_inicio is null or m.fecha >= v_inicio) and (v_fin is null or m.fecha < v_fin)
  ), anterior as (
    select coalesce(sum(cargo - abono), 0) as saldo from m where v_inicio is not null and m.fecha < v_inicio
  )
  select jsonb_build_object(
    'cliente', jsonb_build_object('id', v_cliente.id, 'nombre', v_cliente.nombre, 'documento', v_cliente.documento,
      'activo', v_cliente.activo),
    'desde', p_desde,
    'hasta', p_hasta,
    'saldo_anterior', (select saldo from anterior),
    'movimientos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'fecha', s.fecha, 'tipo', s.tipo, 'documento', s.documento, 'venta_id', s.venta_id,
        'cargo', s.cargo, 'abono', s.abono, 'detalle', s.detalle, 'saldo', s.saldo
      ) order by s.fecha, s.orden, s.id)
      from (
        select r.*, (select saldo from anterior)
          + sum(r.cargo - r.abono) over (order by r.fecha, r.orden, r.id) as saldo
        from rango r
      ) s
    ), '[]'::jsonb),
    'totales', jsonb_build_object(
      'ventas', coalesce((select sum(cargo) from rango where tipo = 'venta'), 0),
      'anulaciones', coalesce((select sum(abono) from rango where tipo = 'anulacion'), 0),
      'cobros', coalesce((select sum(abono) from rango where tipo = 'cobro'), 0),
      'devoluciones', coalesce((select sum(cargo) from rango where tipo = 'devolucion'), 0),
      'adelantos', coalesce((select sum(abono) from rango where tipo = 'adelanto'), 0),
      'adelantos_devueltos', coalesce((select sum(cargo) from rango where tipo in ('devolucion_adelanto','aplicacion_externa')), 0),
      'cargos', coalesce((select sum(cargo) from rango), 0),
      'abonos', coalesce((select sum(abono) from rango), 0)
    ),
    'saldo_final', (select saldo from anterior) + coalesce((select sum(cargo - abono) from rango), 0),
    'saldo_ventas', v_saldo_ventas,
    'saldo_favor', v_saldo_favor,
    'saldo', v_saldo_ventas - v_saldo_favor,
    'cuadra', v_total = v_saldo_ventas - v_saldo_favor
  ) into v_resultado;
  return v_resultado;
end $$;

revoke all on function public.estado_cuenta_cliente(uuid, date, date) from public, anon, authenticated, service_role;
grant execute on function public.estado_cuenta_cliente(uuid, date, date) to authenticated;
