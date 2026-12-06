-- PT-28.1 · Adelantos de clientes.
--   · Un adelanto es un cobro a cuenta de una cotización aprobada o de una orden de trabajo,
--     antes de que exista la venta (por ejemplo, para comprar repuestos).
--   · Entra a la caja el día en que se cobra: en efectivo exige turno abierto y registra un
--     ingreso con registrar_movimiento_caja; con otros medios queda ligado al turno abierto.
--   · Al registrar la venta del mismo documento (cotización o visita de la OT), un trigger lo
--     aplica como cobro de la venta (ventas_taller_cobros con adelanto_id). Ese cobro no se
--     vuelve a contar en la caja: el dinero ya entró con el adelanto.
--   · Si no llega a venderse, el administrador lo libera: se devuelve (retiro de caja o
--     referencia de la transferencia) o queda como saldo a favor del cliente, que luego se
--     aplica a cualquier venta del mismo cliente con aplicar_adelanto.
--   · Nada se borra: la liberación guarda motivo, usuario y fecha.

create table public.adelantos_erp (
  id uuid primary key,
  numero bigint generated always as identity unique,
  codigo text generated always as ('ADL-' || lpad(numero::text, 6, '0')) stored,
  cotizacion_id uuid references public.cotizaciones_erp(id),
  orden_id uuid references public.ordenes_trabajo(id),
  visita_id uuid references public.visitas(id),
  cliente_id uuid references public.clientes(id),
  cliente text not null check (length(cliente) between 2 and 120),
  documento text not null check (length(documento) between 3 and 40),
  importe numeric(12,2) not null check (importe > 0),
  medio text not null check (medio in ('efectivo','tarjeta','transferencia','billetera')),
  referencia text check (length(referencia) between 1 and 100),
  registrado timestamptz not null default now(),
  registrado_por uuid not null references public.perfiles(id),
  turno_caja_id uuid references public.caja_turnos(id),
  movimiento_caja_id uuid unique references public.caja_movimientos(id),
  liberado timestamptz,
  liberado_por uuid references public.perfiles(id),
  destino text check (destino in ('devolucion','saldo_favor')),
  motivo_liberacion text,
  importe_devuelto numeric(12,2) check (importe_devuelto >= 0),
  referencia_devolucion text check (length(referencia_devolucion) between 1 and 100),
  movimiento_devolucion_id uuid unique references public.caja_movimientos(id),
  check (cotizacion_id is not null or orden_id is not null),
  check ((medio = 'efectivo') = (movimiento_caja_id is not null)),
  check (
    (liberado is null and liberado_por is null and destino is null and motivo_liberacion is null
      and importe_devuelto is null and referencia_devolucion is null and movimiento_devolucion_id is null)
    or (liberado is not null and liberado_por is not null and destino is not null
      and length(btrim(motivo_liberacion)) between 3 and 240
      and ((destino = 'devolucion') = (importe_devuelto is not null)))
  )
);

create index adelantos_erp_registrado on public.adelantos_erp (registrado desc, id);
create index adelantos_erp_cotizacion on public.adelantos_erp (cotizacion_id) where cotizacion_id is not null;
create index adelantos_erp_visita on public.adelantos_erp (visita_id) where visita_id is not null;
create index adelantos_erp_cliente on public.adelantos_erp (cliente_id) where cliente_id is not null;
create index adelantos_erp_turno on public.adelantos_erp (turno_caja_id) where turno_caja_id is not null;

alter table public.ventas_taller_cobros add column adelanto_id uuid references public.adelantos_erp(id);
create index ventas_taller_cobros_adelanto on public.ventas_taller_cobros (adelanto_id) where adelanto_id is not null;
create unique index ventas_taller_cobros_adelanto_venta on public.ventas_taller_cobros (adelanto_id, venta_id)
  where adelanto_id is not null;

alter table public.adelantos_erp enable row level security;
revoke all on public.adelantos_erp from public, anon, authenticated, service_role;
grant select on public.adelantos_erp to authenticated;
create policy lectura_adelantos on public.adelantos_erp for select to authenticated
  using ((select privado.rol_sistema()) in ('admin','vendedor','caja'));
create trigger auditoria_adelantos_erp after insert or update or delete on public.adelantos_erp
  for each row execute function privado.registrar_auditoria();

-- Saldo de cada adelanto: aplicado en ventas, devuelto y disponible.
create view public.resumen_adelantos_erp with (security_invoker = true) as
select a.id, a.numero, a.codigo, a.cotizacion_id, a.orden_id, a.visita_id, a.cliente_id, a.cliente,
  a.documento, a.importe, a.medio, a.referencia, a.registrado, a.registrado_por, a.turno_caja_id,
  a.liberado, a.destino, a.motivo_liberacion, a.importe_devuelto, a.referencia_devolucion,
  ap.aplicado,
  a.importe - ap.aplicado - coalesce(a.importe_devuelto, 0) as disponible,
  case
    when a.destino = 'devolucion' then 'devuelto'
    when a.importe - ap.aplicado <= 0 then 'aplicado'
    when a.destino = 'saldo_favor' then 'saldo_favor'
    else 'vigente'
  end as estado,
  p.nombre as registrado_por_nombre
from public.adelantos_erp a
cross join lateral (
  select coalesce(sum(c.importe), 0) as aplicado
  from public.ventas_taller_cobros c where c.adelanto_id = a.id
) ap
left join public.perfiles p on p.id = a.registrado_por;
revoke all on public.resumen_adelantos_erp from public, anon, authenticated, service_role;
grant select on public.resumen_adelantos_erp to authenticated;

-- El cobro que aplica un adelanto no entra otra vez a la caja. Este trigger corre después
-- de asignar_turno_caja_a_cobro (los triggers se ejecutan por orden alfabético).
create function privado.cobro_adelanto_sin_turno() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.adelanto_id is not null then
    new.turno_caja_id := null;
  end if;
  return new;
end $$;
revoke all on function privado.cobro_adelanto_sin_turno() from public, anon, authenticated, service_role;
create trigger zz_cobro_adelanto_sin_turno before insert on public.ventas_taller_cobros
  for each row execute function privado.cobro_adelanto_sin_turno();

-- Cliente de una venta: el de la visita (taller) o el elegido en mostrador.
create function privado.cliente_de_venta(p_venta uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(v.cliente_mostrador_id, vi.cliente_id)
  from public.ventas_taller v left join public.visitas vi on vi.id = v.visita_id
  where v.id = p_venta;
$$;
revoke all on function privado.cliente_de_venta(uuid) from public, anon, authenticated, service_role;

-- Disponible de un adelanto (bloqueado por quien llama).
create function privado.disponible_adelanto(p_adelanto uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select a.importe - coalesce(a.importe_devuelto, 0)
    - coalesce((select sum(c.importe) from public.ventas_taller_cobros c where c.adelanto_id = a.id), 0)
  from public.adelantos_erp a where a.id = p_adelanto;
$$;
revoke all on function privado.disponible_adelanto(uuid) from public, anon, authenticated, service_role;

-- Aplica lo que se pueda de un adelanto al saldo de una venta. Devuelve el cobro creado o null.
create function privado.aplicar_adelanto_a_venta(p_adelanto uuid, p_venta uuid, p_usuario uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_adelanto public.adelantos_erp;
  v_disponible numeric;
  v_total numeric;
  v_cobrado numeric;
  v_importe numeric;
  v_cobro uuid;
begin
  select * into strict v_adelanto from public.adelantos_erp where id = p_adelanto for update;
  select id into v_cobro from public.ventas_taller_cobros where adelanto_id = p_adelanto and venta_id = p_venta;
  if found then return v_cobro; end if;
  v_disponible := privado.disponible_adelanto(p_adelanto);
  select total into strict v_total from public.ventas_taller where id = p_venta and anulada is null;
  select coalesce(sum(importe), 0) into v_cobrado from public.ventas_taller_cobros where venta_id = p_venta;
  v_importe := least(v_disponible, v_total - v_cobrado);
  if v_importe <= 0 then return null; end if;
  v_cobro := gen_random_uuid();
  insert into public.ventas_taller_cobros (id, venta_id, importe, medio, referencia, registrado_por, adelanto_id)
  values (v_cobro, p_venta, v_importe, v_adelanto.medio, 'Adelanto ' || v_adelanto.codigo, p_usuario, p_adelanto);
  return v_cobro;
end $$;
revoke all on function privado.aplicar_adelanto_a_venta(uuid, uuid, uuid) from public, anon, authenticated, service_role;

-- Al nacer la venta de una cotización o visita, se aplican sus adelantos vigentes.
create function privado.aplicar_adelantos_venta_nueva() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_adelanto uuid;
begin
  if new.anulada is not null or (new.cotizacion_id is null and new.visita_id is null) then
    return null;
  end if;
  for v_adelanto in
    select a.id from public.adelantos_erp a
    where a.liberado is null
      and ((new.cotizacion_id is not null and a.cotizacion_id = new.cotizacion_id)
        or (new.visita_id is not null and a.visita_id = new.visita_id))
    order by a.registrado, a.id
  loop
    perform privado.aplicar_adelanto_a_venta(v_adelanto, new.id, coalesce(auth.uid(), new.registrada_por));
  end loop;
  return null;
end $$;
revoke all on function privado.aplicar_adelantos_venta_nueva() from public, anon, authenticated, service_role;
create trigger aplicar_adelantos_venta_nueva after insert on public.ventas_taller
  for each row execute function privado.aplicar_adelantos_venta_nueva();

create function public.registrar_adelanto(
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
  if coalesce(p_medio, '') not in ('efectivo','tarjeta','transferencia','billetera') then
    raise exception 'Elige el medio de pago del adelanto' using errcode = '22023';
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

-- Aplica un adelanto vigente o un saldo a favor a una venta del mismo cliente o documento.
create function public.aplicar_adelanto(p_adelanto uuid, p_venta uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_adelanto public.adelantos_erp;
  v_venta public.ventas_taller;
  v_cobro uuid;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_venta from public.ventas_taller where id = p_venta for update;
  if not found then
    raise exception 'Venta no encontrada' using errcode = '22023';
  end if;
  select * into v_adelanto from public.adelantos_erp where id = p_adelanto for update;
  if not found then
    raise exception 'Adelanto no encontrado' using errcode = '22023';
  end if;
  select id into v_cobro from public.ventas_taller_cobros where adelanto_id = p_adelanto and venta_id = p_venta;
  if found then return v_cobro; end if;
  if v_venta.anulada is not null then
    raise exception 'La venta está anulada' using errcode = '22023';
  end if;
  if v_adelanto.destino = 'devolucion' then
    raise exception 'El adelanto ya fue devuelto' using errcode = '22023';
  end if;
  if not (
    (v_adelanto.cliente_id is not null and v_adelanto.cliente_id = privado.cliente_de_venta(p_venta))
    or (v_adelanto.cotizacion_id is not null and v_adelanto.cotizacion_id = v_venta.cotizacion_id)
    or (v_adelanto.visita_id is not null and v_adelanto.visita_id = v_venta.visita_id)
  ) then
    raise exception 'El adelanto es de otro cliente' using errcode = '22023';
  end if;
  if privado.disponible_adelanto(p_adelanto) <= 0 then
    raise exception 'El adelanto no tiene saldo disponible' using errcode = '22023';
  end if;
  v_cobro := privado.aplicar_adelanto_a_venta(p_adelanto, p_venta, auth.uid());
  if v_cobro is null then
    raise exception 'La venta no tiene saldo pendiente' using errcode = '22023';
  end if;
  return v_cobro;
end $$;

-- Libera lo disponible de un adelanto: se devuelve al cliente o queda como saldo a favor.
create function public.liberar_adelanto(p_adelanto uuid, p_destino text, p_motivo text, p_referencia text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_adelanto public.adelantos_erp;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_referencia text := nullif(btrim(coalesce(p_referencia, '')), '');
  v_disponible numeric;
  v_turno uuid;
  v_movimiento uuid;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Solo el administrador devuelve o libera adelantos' using errcode = '42501';
  end if;
  if coalesce(p_destino, '') not in ('devolucion','saldo_favor') then
    raise exception 'Elige si el adelanto se devuelve o queda como saldo a favor' using errcode = '22023';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo (3 a 240 caracteres)' using errcode = '22023';
  end if;
  select * into v_adelanto from public.adelantos_erp where id = p_adelanto for update;
  if not found then
    raise exception 'Adelanto no encontrado' using errcode = '22023';
  end if;
  if v_adelanto.liberado is not null then
    if v_adelanto.destino = p_destino and v_adelanto.motivo_liberacion = v_motivo then return; end if;
    raise exception 'El adelanto ya fue liberado' using errcode = '22023';
  end if;
  v_disponible := privado.disponible_adelanto(p_adelanto);
  if v_disponible <= 0 then
    raise exception 'El adelanto ya se aplicó por completo a la venta' using errcode = '22023';
  end if;

  if p_destino = 'saldo_favor' then
    if v_adelanto.cliente_id is null then
      raise exception 'El adelanto no tiene un cliente registrado: solo puede devolverse' using errcode = '22023';
    end if;
    update public.adelantos_erp
    set liberado = clock_timestamp(), liberado_por = auth.uid(), destino = 'saldo_favor', motivo_liberacion = v_motivo
    where id = p_adelanto;
    return;
  end if;

  if v_adelanto.medio = 'efectivo' then
    perform privado.bloquear_caja(auth.uid());
    select id into v_turno from public.caja_turnos where operador_id = auth.uid() and cerrada is null;
    if not found then
      raise exception 'Abre tu turno de caja para devolver el adelanto en efectivo' using errcode = '22023';
    end if;
    v_movimiento := public.registrar_movimiento_caja(gen_random_uuid(), v_turno, 'retiro', v_disponible,
      'Devolución de adelanto ' || v_adelanto.codigo);
    v_referencia := null;
  elsif v_referencia is null or length(v_referencia) > 100 then
    raise exception 'Escribe la referencia de la devolución (operación o voucher, hasta 100 caracteres)'
      using errcode = '22023';
  end if;
  update public.adelantos_erp
  set liberado = clock_timestamp(), liberado_por = auth.uid(), destino = 'devolucion', motivo_liberacion = v_motivo,
    importe_devuelto = v_disponible, referencia_devolucion = v_referencia, movimiento_devolucion_id = v_movimiento
  where id = p_adelanto;
end $$;

-- Documentos que admiten adelanto: cotizaciones aprobadas y OT abiertas sin venta vigente.
create function public.documentos_para_adelanto(p_termino text)
returns table (origen text, id uuid, documento text, cliente text, placa text, total numeric, adelantado numeric)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_termino text := lower(btrim(coalesce(p_termino, '')));
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_termino) > 80 then
    raise exception 'Escribe hasta 80 caracteres' using errcode = '22023';
  end if;
  return query
  select * from (
    select 'cotizacion'::text, q.id, q.codigo || ' v' || q.version, coalesce(c.nombre, q.cliente_libre), vh.placa,
      q.total,
      coalesce((select sum(privado.disponible_adelanto(a.id)) from public.adelantos_erp a
        where a.liberado is null and (a.cotizacion_id = q.id or (q.visita_id is not null and a.visita_id = q.visita_id))), 0)
    from public.cotizaciones_erp q
    left join public.clientes c on c.id = q.cliente_id
    left join public.vehiculos vh on vh.id = q.vehiculo_id
    where q.estado = 'aprobada'
      and not exists (select 1 from public.ventas_taller v where v.cotizacion_id = q.id and v.anulada is null)
      and (q.visita_id is null or not exists (
        select 1 from public.ventas_taller v where v.visita_id = q.visita_id and v.anulada is null))
      and (v_termino = '' or lower(q.codigo || ' ' || coalesce(c.nombre, q.cliente_libre, '') || ' '
        || coalesce(vh.placa, '')) like '%' || v_termino || '%')
    union all
    select 'orden'::text, o.id, o.codigo, c.nombre, o.placa,
      coalesce(qa.total, qp.total),
      coalesce((select sum(privado.disponible_adelanto(a.id)) from public.adelantos_erp a
        where a.liberado is null and a.visita_id = o.visita_id), 0)
    from public.ordenes_trabajo o
    join public.visitas vi on vi.id = o.visita_id
    join public.clientes c on c.id = vi.cliente_id
    left join public.cotizaciones_erp qa on qa.id = vi.cotizacion_aprobada_id
    left join public.cotizaciones qp on qp.visita_id = vi.id and qp.rechazada is null
      and vi.estado in ('aprobado','en_proceso','listo','entregado')
    where o.estado not in ('cancelado','entregado') and vi.salida is null
      and coalesce(qa.total, qp.total, 0) > 0
      and not exists (select 1 from public.ventas_taller v where v.visita_id = o.visita_id and v.anulada is null)
      and (v_termino = '' or lower(o.codigo || ' ' || c.nombre || ' ' || o.placa) like '%' || v_termino || '%')
  ) d
  order by 3 desc
  limit 30;
end $$;

revoke all on function public.registrar_adelanto(uuid, text, uuid, numeric, text, text),
  public.aplicar_adelanto(uuid, uuid), public.liberar_adelanto(uuid, text, text, text),
  public.documentos_para_adelanto(text)
  from public, anon, authenticated, service_role;
grant execute on function public.registrar_adelanto(uuid, text, uuid, numeric, text, text),
  public.aplicar_adelanto(uuid, uuid), public.liberar_adelanto(uuid, text, text, text),
  public.documentos_para_adelanto(text)
  to authenticated;
