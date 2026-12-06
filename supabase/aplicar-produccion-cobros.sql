-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (6 archivos)
-- 20261207080000_adelantos.sql … 20261207080500_adelantos_yape_plin.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.depositar_caja_banco(uuid,uuid,uuid,numeric,text)') is not null) then
    raise exception 'Falta una migración anterior (20261207070300_cuentas_bancarias). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.registrar_adelanto(uuid,text,uuid,numeric,text,text)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207080000_adelantos.sql
-- ---------------------------------------------------------------------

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

-- ---------------------------------------------------------------------
-- 20261207080100_estado_cuenta.sql
-- ---------------------------------------------------------------------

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

-- ---------------------------------------------------------------------
-- 20261207080200_cuentas_por_cobrar.sql
-- ---------------------------------------------------------------------

-- PT-28.2 · Cuentas por cobrar por cliente y antigüedad, calculadas en la base sin límite.
--   · Una venta forma parte de la CxC a una fecha de corte si estaba registrada, no estaba
--     anulada y tenía saldo (total − cobros registrados hasta ese día, hora de Lima).
--   · Antigüedad desde la fecha de la venta: 0–30, 31–60, 61–90 y más de 90 días.
--   · Vista «demo» = todas las ventas; «ruc» = solo las fiscales (comprobante aceptado por
--     SUNAT en producción y sin nota de crédito aceptada), igual que ventas_demo_ruc_erp.
--   · Por cliente informa también su saldo a favor (adelantos disponibles a hoy).

create function public.cuentas_por_cobrar_erp(
  p_vista text, p_corte date, p_buscar text, p_tramo integer, p_limite integer, p_desde integer
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_hoy date := (now() at time zone 'America/Lima')::date;
  v_corte date := coalesce(p_corte, v_hoy);
  v_fin timestamptz;
  v_vista text := coalesce(nullif(p_vista, ''), 'demo');
  v_buscar text := lower(btrim(coalesce(p_buscar, '')));
  v_limite integer := coalesce(p_limite, 25);
  v_desde integer := coalesce(p_desde, 0);
  v_resultado jsonb;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','vendedor','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if v_vista not in ('demo','ruc') then
    raise exception 'Vista inválida: usa demo o ruc' using errcode = '22023';
  end if;
  if v_corte > v_hoy or v_corte < date '2000-01-01' then
    raise exception 'La fecha de corte no puede ser futura' using errcode = '22023';
  end if;
  if p_tramo is not null and p_tramo not between 0 and 3 then
    raise exception 'Tramo de antigüedad inválido' using errcode = '22023';
  end if;
  if v_limite not between 1 and 10000 or v_desde not between 0 and 1000000 or length(v_buscar) > 80 then
    raise exception 'Paginación o búsqueda inválida' using errcode = '22023';
  end if;
  v_fin := (v_corte + 1)::timestamp at time zone 'America/Lima';

  with base as (
    select v.id, v.numero, v.registrada, v.total, v.documento, v.placa,
      coalesce(v.cliente_mostrador_id, vi.cliente_id) as cliente_id,
      coalesce(c.nombre, v.cliente) as cliente,
      v.total - coalesce((
        select sum(k.importe) from public.ventas_taller_cobros k
        where k.venta_id = v.id and k.registrado < v_fin
      ), 0) as saldo,
      v_corte - (v.registrada at time zone 'America/Lima')::date as dias
    from public.ventas_taller v
    left join public.visitas vi on vi.id = v.visita_id
    left join public.clientes c on c.id = coalesce(v.cliente_mostrador_id, vi.cliente_id)
    where v.registrada < v_fin
      and (v.anulada is null or v.anulada >= v_fin)
      and (v_vista = 'demo' or (
        exists (select 1 from public.cpe_ventas_erp e
          where e.venta_id = v.id and e.ambiente = 'produccion' and e.estado = 'aceptado')
        and not exists (select 1 from public.notas_credito_erp n
          where n.venta_id = v.id and n.ambiente = 'produccion' and n.estado = 'aceptado')))
  ), pendientes as (
    select b.*, case when b.dias <= 30 then 0 when b.dias <= 60 then 1 when b.dias <= 90 then 2 else 3 end as tramo
    from base b where b.saldo > 0
  ), filtradas as (
    select * from pendientes p
    where (p_tramo is null or p.tramo = p_tramo)
      and (v_buscar = '' or lower(concat_ws(' ', p.cliente, p.documento, p.placa, 'NV-' || p.numero))
        like '%' || v_buscar || '%')
  ), clientes as (
    select f.cliente_id, min(f.cliente) as cliente, min(f.documento) as documento,
      jsonb_build_array(
        coalesce(sum(f.saldo) filter (where f.tramo = 0), 0),
        coalesce(sum(f.saldo) filter (where f.tramo = 1), 0),
        coalesce(sum(f.saldo) filter (where f.tramo = 2), 0),
        coalesce(sum(f.saldo) filter (where f.tramo = 3), 0)) as tramos,
      sum(f.saldo) as total, count(*) as ventas,
      coalesce((select sum(privado.disponible_adelanto(a.id)) from public.adelantos_erp a
        where f.cliente_id is not null and a.cliente_id = f.cliente_id
          and coalesce(a.destino, '') <> 'devolucion'), 0) as saldo_favor
    from filtradas f
    -- Las ventas sin cliente registrado se listan una por una.
    group by f.cliente_id, case when f.cliente_id is null then f.id end
  )
  select jsonb_build_object(
    'corte', v_corte,
    'vista', v_vista,
    'total', coalesce((select sum(saldo) from pendientes), 0),
    'cantidad_total', (select count(*) from pendientes),
    'saldos', jsonb_build_array(
      coalesce((select sum(saldo) from filtradas where tramo = 0), 0),
      coalesce((select sum(saldo) from filtradas where tramo = 1), 0),
      coalesce((select sum(saldo) from filtradas where tramo = 2), 0),
      coalesce((select sum(saldo) from filtradas where tramo = 3), 0)),
    'total_filtrado', coalesce((select sum(saldo) from filtradas), 0),
    'cantidad', (select count(*) from filtradas),
    'clientes', coalesce((select jsonb_agg(jsonb_build_object(
        'cliente_id', k.cliente_id, 'cliente', k.cliente, 'documento', k.documento, 'tramos', k.tramos,
        'total', k.total, 'ventas', k.ventas, 'saldo_favor', k.saldo_favor
      ) order by k.total desc, k.cliente) from clientes k), '[]'::jsonb),
    'ventas', coalesce((select jsonb_agg(to_jsonb(p) order by p.registrada, p.id) from (
        select f.id, f.numero, f.registrada, f.cliente_id, f.cliente, f.documento, f.placa, f.total, f.saldo,
          f.dias, f.tramo
        from filtradas f order by f.registrada, f.id offset v_desde limit v_limite
      ) p), '[]'::jsonb)
  ) into v_resultado;
  return v_resultado;
end $$;

revoke all on function public.cuentas_por_cobrar_erp(text, date, text, integer, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.cuentas_por_cobrar_erp(text, date, text, integer, integer, integer)
  to authenticated;

-- ---------------------------------------------------------------------
-- 20261207080300_fusion_clientes.sql
-- ---------------------------------------------------------------------

-- PT-15.1 · Fusión de clientes duplicados.
--   · fusionar_clientes(conservar, eliminar, motivo), solo admin: mueve al cliente conservado
--     vehículos, visitas (y con ellas actas, órdenes de trabajo, cotizaciones y mantenimientos),
--     historial de propietarios, ventas de mostrador, cotizaciones de mostrador, ventas
--     suspendidas, adelantos y cualquier otra tabla que apunte a clientes.
--   · Nada se borra: el duplicado queda inactivo y marcado como fusionado en el conservado.
--     Cada cambio queda en auditoría (triggers) y la fusión en fusiones_clientes, con el
--     número de registros movidos por tabla.
--   · Las ventas conservan el nombre y documento con que se emitieron (son documentos ya
--     entregados); solo cambia a qué cliente pertenecen.
--   · Las llaves compuestas (visita, vehículo, cliente) pasan a ON UPDATE CASCADE para que el
--     cliente de una visita se mueva junto con sus documentos.

alter table public.clientes
  add column fusionado_en uuid references public.clientes(id),
  add column fusionado timestamptz,
  add column fusionado_por uuid references public.perfiles(id),
  add constraint clientes_fusion check (
    (fusionado_en is null and fusionado is null and fusionado_por is null)
    or (fusionado_en is not null and fusionado is not null and fusionado_por is not null
      and fusionado_en <> id and not activo)
  );

create table public.fusiones_clientes (
  id uuid primary key default gen_random_uuid(),
  conservado_id uuid not null references public.clientes(id),
  eliminado_id uuid not null unique references public.clientes(id),
  motivo text not null check (length(btrim(motivo)) between 3 and 240),
  movidos jsonb not null,
  registrada timestamptz not null default now(),
  registrada_por uuid not null references public.perfiles(id),
  check (conservado_id <> eliminado_id)
);
alter table public.fusiones_clientes enable row level security;
revoke all on public.fusiones_clientes from public, anon, authenticated, service_role;
grant select on public.fusiones_clientes to authenticated;
create policy lectura_fusiones_clientes on public.fusiones_clientes for select to authenticated
  using ((select privado.rol_sistema()) in ('admin','vendedor','caja'));
create trigger auditoria_fusiones_clientes after insert or update or delete on public.fusiones_clientes
  for each row execute function privado.registrar_auditoria();

-- Un cliente fusionado no se reactiva ni cambia de destino.
create function privado.cliente_fusionado_fijo() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.fusionado_en is not null
    and (new.activo or new.fusionado_en is distinct from old.fusionado_en) then
    raise exception 'Este cliente se fusionó con otro y no se puede reactivar; usa el cliente conservado'
      using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function privado.cliente_fusionado_fijo() from public, anon, authenticated, service_role;
create trigger clientes_fusionado_fijo before update on public.clientes
  for each row execute function privado.cliente_fusionado_fijo();

-- Las llaves compuestas hacia visitas siguen al cliente de la visita.
do $$
declare
  r record;
begin
  for r in
    select c.conname, c.conrelid::regclass as tabla, pg_get_constraintdef(c.oid) as def
    from pg_constraint c
    where c.contype = 'f' and c.confrelid = 'public.visitas'::regclass
      and c.confupdtype <> 'c'
      and exists (
        select 1 from unnest(c.confkey) k
        join pg_attribute a on a.attrelid = c.confrelid and a.attnum = k
        where a.attname = 'cliente_id'
      )
  loop
    execute format('alter table %s drop constraint %I, add constraint %I %s on update cascade',
      r.tabla, r.conname, r.conname, r.def);
  end loop;
end $$;

-- La visita debe ser del propietario actual, salvo cuando pasa al cliente en que se fusionó
-- el suyo (las visitas antiguas de un vehículo que ya cambió de dueño conservan su historia).
create or replace function privado.visita_del_propietario() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.vehiculo_id = old.vehiculo_id and exists (
    select 1 from public.clientes c where c.id = old.cliente_id and c.fusionado_en = new.cliente_id
  ) then
    return new;
  end if;
  if new.cliente_id is distinct from (select v.cliente_id from public.vehiculos v where v.id = new.vehiculo_id) then
    raise exception 'La visita debe ser del propietario actual del vehículo' using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function privado.visita_del_propietario() from public, anon, authenticated, service_role;

create function public.fusionar_clientes(p_conservar uuid, p_eliminar uuid, p_motivo text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_conservar public.clientes;
  v_eliminar public.clientes;
  v_fusion public.fusiones_clientes;
  v_movidos jsonb := '{}'::jsonb;
  v_hoy date := (now() at time zone 'America/Lima')::date;
  v_filas bigint;
  v_doble record;
  r record;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Solo el administrador fusiona clientes' using errcode = '42501';
  end if;
  if p_conservar is null or p_eliminar is null then
    raise exception 'Elige el cliente que se conserva y el duplicado' using errcode = '22023';
  end if;
  if p_conservar = p_eliminar then
    raise exception 'Elige dos clientes distintos' using errcode = '22023';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo de la fusión (3 a 240 caracteres)' using errcode = '22023';
  end if;

  -- Bloqueo en orden fijo para que dos fusiones cruzadas no se esperen entre sí.
  perform 1 from public.clientes where id in (p_conservar, p_eliminar) order by id for update;
  select * into v_conservar from public.clientes where id = p_conservar;
  select * into v_eliminar from public.clientes where id = p_eliminar;
  if v_conservar.id is null or v_eliminar.id is null then
    raise exception 'Cliente no encontrado' using errcode = '22023';
  end if;
  select * into v_fusion from public.fusiones_clientes where eliminado_id = p_eliminar;
  if found then
    if v_fusion.conservado_id = p_conservar then return v_fusion.id; end if;
    raise exception 'El duplicado ya se fusionó con otro cliente' using errcode = '22023';
  end if;
  if v_conservar.fusionado_en is not null then
    raise exception 'El cliente que se conserva ya fue fusionado en otro; elige ese' using errcode = '22023';
  end if;

  -- 1. El duplicado queda inactivo y marcado (lo exige el trigger de visitas).
  update public.clientes
  set activo = false, fusionado_en = p_conservar, fusionado = clock_timestamp(), fusionado_por = auth.uid(),
    documento = case when v_conservar.documento is null then null else documento end
  where id = p_eliminar;
  -- Si el conservado no tiene documento ni contacto, hereda los del duplicado.
  update public.clientes set
    documento = coalesce(documento, v_eliminar.documento),
    telefono = coalesce(telefono, v_eliminar.telefono),
    whatsapp = coalesce(whatsapp, v_eliminar.whatsapp),
    correo = coalesce(correo, v_eliminar.correo),
    direccion = coalesce(direccion, v_eliminar.direccion),
    etiquetas = (select coalesce(array_agg(u.e order by u.e), '{}') from (
      select x.e from (select unnest(etiquetas) as e union select unnest(v_eliminar.etiquetas)) x
      order by x.e limit 10) u)
  where id = p_conservar;

  -- 2. Historial de propietarios: si ambos tienen un vínculo vigente con el mismo vehículo,
  --    se cierra uno (el que no es principal) para no duplicar el vínculo.
  for v_doble in
    select e.id as eliminar_id, e.principal as eliminar_principal, c.id as conservar_id, c.principal as conservar_principal
    from public.propietarios_vehiculo e
    join public.propietarios_vehiculo c on c.vehiculo_id = e.vehiculo_id and c.cliente_id = p_conservar and c.hasta is null
    where e.cliente_id = p_eliminar and e.hasta is null
  loop
    update public.propietarios_vehiculo
    set hasta = greatest(desde, v_hoy), motivo_fin = 'Fusión de clientes duplicados'
    where id = case when v_doble.eliminar_principal and not v_doble.conservar_principal
      then v_doble.conservar_id else v_doble.eliminar_id end;
  end loop;

  -- 3. Vehículos y visitas (la visita arrastra actas, órdenes, cotizaciones y mantenimientos).
  update public.vehiculos set cliente_id = p_conservar where cliente_id = p_eliminar;
  get diagnostics v_filas = row_count;
  v_movidos := v_movidos || jsonb_build_object('vehiculos', v_filas);
  update public.visitas set cliente_id = p_conservar where cliente_id = p_eliminar;
  get diagnostics v_filas = row_count;
  v_movidos := v_movidos || jsonb_build_object('visitas', v_filas);

  -- 4. Toda otra columna que apunte a clientes, o se llame cliente_id, en tablas de la base.
  for r in
    select distinct n.nspname as esquema, t.relname as tabla, a.attname as columna
    from pg_class t
    join pg_namespace n on n.oid = t.relnamespace
    join pg_attribute a on a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped
    where n.nspname in ('public','privado') and t.relkind in ('r','p')
      and a.atttypid = 'uuid'::regtype
      and not (t.relname = 'clientes' and n.nspname = 'public')
      and not (t.relname = 'fusiones_clientes' and n.nspname = 'public')
      and not (t.relname in ('vehiculos','visitas') and n.nspname = 'public' and a.attname = 'cliente_id')
      and (a.attname = 'cliente_id' or exists (
        select 1 from pg_constraint k
        where k.contype = 'f' and k.conrelid = t.oid and k.confrelid = 'public.clientes'::regclass
          and k.conkey = array[a.attnum]
      ))
    order by 1, 2, 3
  loop
    execute format('update %I.%I set %I = $1 where %I = $2', r.esquema, r.tabla, r.columna, r.columna)
      using p_conservar, p_eliminar;
    get diagnostics v_filas = row_count;
    if v_filas > 0 then
      v_movidos := v_movidos || jsonb_build_object(r.tabla || '.' || r.columna, v_filas);
    end if;
  end loop;

  insert into public.fusiones_clientes (conservado_id, eliminado_id, motivo, movidos, registrada_por)
  values (p_conservar, p_eliminar, v_motivo, v_movidos, auth.uid())
  returning * into v_fusion;
  return v_fusion.id;
end $$;

-- Candidatos a duplicado: mismo documento normalizado o nombre parecido.
create function public.buscar_duplicados_cliente(p_cliente uuid, p_termino text)
returns table (id uuid, nombre text, documento text, telefono text, vehiculos bigint, visitas bigint, mismo_documento boolean)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_cliente public.clientes;
  v_termino text := lower(btrim(coalesce(p_termino, '')));
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_cliente from public.clientes where clientes.id = p_cliente;
  if not found then
    raise exception 'Cliente no encontrado' using errcode = '22023';
  end if;
  if length(v_termino) > 80 then
    raise exception 'Escribe hasta 80 caracteres' using errcode = '22023';
  end if;
  return query
  select c.id, c.nombre, c.documento, c.telefono,
    (select count(*) from public.vehiculos v where v.cliente_id = c.id),
    (select count(*) from public.visitas v where v.cliente_id = c.id),
    c.documento_normalizado is not distinct from v_cliente.documento_normalizado and c.documento_normalizado is not null
  from public.clientes c
  where c.id <> p_cliente and c.fusionado_en is null
    and (
      (v_termino = '' and (
        (c.documento_normalizado is not null and c.documento_normalizado = v_cliente.documento_normalizado)
        or lower(c.nombre) = lower(v_cliente.nombre)))
      or (v_termino <> '' and lower(c.nombre || ' ' || coalesce(c.documento, '')) like '%' || v_termino || '%')
    )
  order by 7 desc, c.nombre
  limit 20;
end $$;

revoke all on function public.fusionar_clientes(uuid, uuid, text), public.buscar_duplicados_cliente(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.fusionar_clientes(uuid, uuid, text), public.buscar_duplicados_cliente(uuid, text)
  to authenticated;

-- ---------------------------------------------------------------------
-- 20261207080400_dolares.sql
-- ---------------------------------------------------------------------

-- PT-28.3 · Dólares: moneda, importe original, tipo de cambio y fuente por documento y cobro.
--   · tipos_cambio_erp guarda el tipo de cambio del día (compra y venta) y su fuente. Lo registra
--     el administrador; una corrección exige motivo y queda en auditoría.
--   · Los importes del ERP siguen en soles (moneda funcional): caja, CxC, estado de cuenta y
--     reportes no cambian. Una cotización o venta «en dólares» guarda además su moneda, el tipo
--     de cambio usado, su fuente y su total en dólares (total en soles / tipo de cambio).
--   · Una venta en dólares se cobra con registrar_cobro_moneda (en soles o en dólares) usando el
--     tipo de cambio del día del cobro: descuenta la deuda en dólares y su valor en soles al
--     tipo de cambio de la venta. La diferencia con lo recibido en soles queda en el cobro como
--     diferencia de cambio y, si es efectivo con turno abierto, como ingreso o retiro de caja.
--   · Criterio por confirmar con el contador: qué tipo de cambio usar (compra o venta, SBS o
--     SUNAT) y cómo contabilizar la diferencia de cambio. Hoy se usa el tipo «venta» del día.

create table public.tipos_cambio_erp (
  id uuid primary key default gen_random_uuid(),
  fecha date not null unique,
  compra numeric(10,4) not null check (compra > 0),
  venta numeric(10,4) not null check (venta > 0 and venta >= compra),
  fuente text not null check (fuente in ('sbs','sunat','bcrp','manual')),
  registrado timestamptz not null default now(),
  registrado_por uuid not null references public.perfiles(id),
  motivo_correccion text check (length(motivo_correccion) between 3 and 240)
);
alter table public.tipos_cambio_erp enable row level security;
revoke all on public.tipos_cambio_erp from public, anon, authenticated, service_role;
grant select on public.tipos_cambio_erp to authenticated;
create policy lectura_tipos_cambio on public.tipos_cambio_erp for select to authenticated
  using ((select privado.rol_sistema()) in ('admin','vendedor','caja'));
create trigger auditoria_tipos_cambio_erp after insert or update or delete on public.tipos_cambio_erp
  for each row execute function privado.registrar_auditoria();

alter table public.cotizaciones_erp
  add column moneda text not null default 'PEN' check (moneda in ('PEN','USD')),
  add column tipo_cambio numeric(10,4) check (tipo_cambio > 0),
  add column fuente_tipo_cambio text,
  add column fecha_tipo_cambio date,
  add constraint cotizaciones_erp_moneda check (
    (moneda = 'PEN' and tipo_cambio is null and fuente_tipo_cambio is null and fecha_tipo_cambio is null)
    or (moneda = 'USD' and tipo_cambio is not null and fuente_tipo_cambio is not null and fecha_tipo_cambio is not null)
  );

alter table public.ventas_taller
  add column moneda text not null default 'PEN' check (moneda in ('PEN','USD')),
  add column tipo_cambio numeric(10,4) check (tipo_cambio > 0),
  add column fuente_tipo_cambio text,
  add column fecha_tipo_cambio date,
  add column total_moneda numeric(12,2) check (total_moneda > 0),
  add constraint ventas_taller_moneda check (
    (moneda = 'PEN' and tipo_cambio is null and fuente_tipo_cambio is null and fecha_tipo_cambio is null
      and total_moneda is null)
    or (moneda = 'USD' and tipo_cambio is not null and fuente_tipo_cambio is not null
      and fecha_tipo_cambio is not null and total_moneda is not null)
  );
create trigger auditoria_ventas_taller_moneda after update of moneda, tipo_cambio on public.ventas_taller
  for each row execute function privado.registrar_auditoria();

alter table public.ventas_taller_cobros
  add column moneda text not null default 'PEN' check (moneda in ('PEN','USD')),
  add column importe_moneda numeric(12,2) check (importe_moneda > 0),
  add column tipo_cambio numeric(10,4) check (tipo_cambio > 0),
  add column fuente_tipo_cambio text,
  add column aplicado_moneda numeric(12,2) check (aplicado_moneda > 0),
  add column recibido_pen numeric(12,2) check (recibido_pen > 0),
  add column diferencia_cambio numeric(12,2),
  add column movimiento_diferencia_id uuid unique references public.caja_movimientos(id),
  add constraint ventas_taller_cobros_moneda check (
    (moneda = 'PEN' or (importe_moneda is not null and tipo_cambio is not null and fuente_tipo_cambio is not null))
  );

-- Tipo de cambio de un día (o el último anterior si se pide «a la fecha»).
create function privado.tipo_cambio_dia(p_fecha date) returns public.tipos_cambio_erp
language plpgsql stable security definer set search_path = '' as $$
declare
  v public.tipos_cambio_erp;
begin
  select * into v from public.tipos_cambio_erp where fecha = p_fecha;
  if not found then
    raise exception 'Registra el tipo de cambio del % antes de operar en dólares',
      to_char(p_fecha, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  return v;
end $$;
revoke all on function privado.tipo_cambio_dia(date) from public, anon, authenticated, service_role;

create function public.registrar_tipo_cambio(
  p_fecha date, p_compra numeric, p_venta numeric, p_fuente text, p_motivo text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_existente public.tipos_cambio_erp;
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
  v_id uuid;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Solo el administrador registra el tipo de cambio' using errcode = '42501';
  end if;
  if p_fecha is null or p_fecha > (now() at time zone 'America/Lima')::date or p_fecha < date '2000-01-01' then
    raise exception 'La fecha del tipo de cambio no puede ser futura' using errcode = '22023';
  end if;
  if p_compra is null or p_venta is null or p_compra not between 0.0001 and 99.9999
    or p_venta not between 0.0001 and 99.9999 or scale(p_compra) > 4 or scale(p_venta) > 4 then
    raise exception 'Escribe compra y venta con hasta 4 decimales (por ejemplo 3.7520)' using errcode = '22023';
  end if;
  if p_compra > p_venta then
    raise exception 'El tipo de cambio compra no puede ser mayor que el de venta' using errcode = '22023';
  end if;
  if coalesce(p_fuente, '') not in ('sbs','sunat','bcrp','manual') then
    raise exception 'Elige la fuente del tipo de cambio' using errcode = '22023';
  end if;
  if length(v_motivo) > 240 then
    raise exception 'El motivo admite hasta 240 caracteres' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sefting.tipo_cambio:' || p_fecha::text, 0));
  select * into v_existente from public.tipos_cambio_erp where fecha = p_fecha for update;
  if found then
    if v_existente.compra = p_compra and v_existente.venta = p_venta and v_existente.fuente = p_fuente then
      return v_existente.id;
    end if;
    if v_motivo is null or length(v_motivo) < 3 then
      raise exception 'Ya hay un tipo de cambio para ese día: escribe el motivo de la corrección' using errcode = '22023';
    end if;
    -- Los documentos ya registrados guardan su propio tipo de cambio y no cambian.
    update public.tipos_cambio_erp
    set compra = p_compra, venta = p_venta, fuente = p_fuente, motivo_correccion = v_motivo,
      registrado = now(), registrado_por = auth.uid()
    where id = v_existente.id;
    return v_existente.id;
  end if;
  insert into public.tipos_cambio_erp (fecha, compra, venta, fuente, registrado_por)
  values (p_fecha, p_compra, p_venta, p_fuente, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

-- Cotización en borrador expresada en dólares (o de vuelta a soles).
create function public.definir_moneda_cotizacion(p_id uuid, p_moneda text, p_fecha date) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_cotizacion public.cotizaciones_erp;
  v_tc public.tipos_cambio_erp;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_moneda, '') not in ('PEN','USD') then
    raise exception 'Elige la moneda: soles (PEN) o dólares (USD)' using errcode = '22023';
  end if;
  select * into v_cotizacion from public.cotizaciones_erp where id = p_id for update;
  if not found then
    raise exception 'Cotización no encontrada' using errcode = '22023';
  end if;
  if v_cotizacion.estado <> 'borrador' then
    raise exception 'Solo se cambia la moneda de una cotización en borrador' using errcode = '22023';
  end if;
  if p_moneda = 'PEN' then
    update public.cotizaciones_erp
    set moneda = 'PEN', tipo_cambio = null, fuente_tipo_cambio = null, fecha_tipo_cambio = null
    where id = p_id;
    return;
  end if;
  v_tc := privado.tipo_cambio_dia(coalesce(p_fecha, (now() at time zone 'America/Lima')::date));
  update public.cotizaciones_erp
  set moneda = 'USD', tipo_cambio = v_tc.venta, fuente_tipo_cambio = v_tc.fuente, fecha_tipo_cambio = v_tc.fecha
  where id = p_id;
end $$;

-- La venta de una cotización en dólares nace en dólares con el tipo de cambio del día de la venta.
create function privado.moneda_venta_nueva() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_moneda text;
  v_tc public.tipos_cambio_erp;
begin
  if new.cotizacion_id is null or new.moneda = 'USD' then return new; end if;
  select moneda into v_moneda from public.cotizaciones_erp where id = new.cotizacion_id;
  if v_moneda is distinct from 'USD' then return new; end if;
  v_tc := privado.tipo_cambio_dia((coalesce(new.registrada, now()) at time zone 'America/Lima')::date);
  new.moneda := 'USD';
  new.tipo_cambio := v_tc.venta;
  new.fuente_tipo_cambio := v_tc.fuente;
  new.fecha_tipo_cambio := v_tc.fecha;
  new.total_moneda := round((new.subtotal + new.igv) / v_tc.venta, 2);
  return new;
end $$;
revoke all on function privado.moneda_venta_nueva() from public, anon, authenticated, service_role;
create trigger moneda_venta_nueva before insert on public.ventas_taller
  for each row execute function privado.moneda_venta_nueva();

-- Expresa en dólares (o de vuelta en soles) una venta sin cobros ni comprobante.
create function public.definir_moneda_venta(p_venta uuid, p_moneda text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_venta public.ventas_taller;
  v_tc public.tipos_cambio_erp;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_moneda, '') not in ('PEN','USD') then
    raise exception 'Elige la moneda: soles (PEN) o dólares (USD)' using errcode = '22023';
  end if;
  select * into v_venta from public.ventas_taller where id = p_venta for update;
  if not found then
    raise exception 'Venta no encontrada' using errcode = '22023';
  end if;
  if v_venta.moneda = p_moneda then return; end if;
  if v_venta.anulada is not null then
    raise exception 'La venta está anulada' using errcode = '22023';
  end if;
  if exists (select 1 from public.ventas_taller_cobros where venta_id = p_venta) then
    raise exception 'La venta ya tiene cobros: su moneda no se puede cambiar' using errcode = '22023';
  end if;
  if exists (select 1 from public.cpe_ventas_erp where venta_id = p_venta) then
    raise exception 'La venta ya tiene comprobante electrónico: su moneda no se puede cambiar' using errcode = '22023';
  end if;
  if p_moneda = 'PEN' then
    update public.ventas_taller
    set moneda = 'PEN', tipo_cambio = null, fuente_tipo_cambio = null, fecha_tipo_cambio = null, total_moneda = null
    where id = p_venta;
    return;
  end if;
  v_tc := privado.tipo_cambio_dia((now() at time zone 'America/Lima')::date);
  update public.ventas_taller
  set moneda = 'USD', tipo_cambio = v_tc.venta, fuente_tipo_cambio = v_tc.fuente, fecha_tipo_cambio = v_tc.fecha,
    total_moneda = round(v_venta.total / v_tc.venta, 2)
  where id = p_venta;
end $$;

-- Saldo en la moneda de la venta.
create view public.resumen_moneda_ventas with (security_invoker = true) as
select v.id as venta_id, v.numero, v.cliente, v.registrada, v.moneda, v.tipo_cambio, v.fuente_tipo_cambio,
  v.fecha_tipo_cambio, v.total, v.total_moneda, v.anulada,
  coalesce(c.aplicado, 0) as cobrado_moneda,
  case when v.anulada is null then v.total_moneda - coalesce(c.aplicado, 0) else 0 end as saldo_moneda,
  coalesce(c.diferencia, 0) as diferencia_cambio
from public.ventas_taller v
left join lateral (
  select sum(k.aplicado_moneda) as aplicado, sum(k.diferencia_cambio) as diferencia
  from public.ventas_taller_cobros k where k.venta_id = v.id
) c on true
where v.moneda = 'USD';
revoke all on public.resumen_moneda_ventas from public, anon, authenticated, service_role;
grant select on public.resumen_moneda_ventas to authenticated;

-- Todo cobro de una venta en dólares lleva su equivalente en dólares. Un adelanto (en soles)
-- se convierte al tipo de cambio de la venta; el cobro normal en soles se rechaza.
create function privado.cobro_venta_en_dolares() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_venta public.ventas_taller;
  v_aplicado numeric;
  v_cobrado numeric;
begin
  select * into v_venta from public.ventas_taller where id = new.venta_id;
  if v_venta.moneda is distinct from 'USD' then
    if new.aplicado_moneda is not null then
      raise exception 'La venta está en soles' using errcode = '22023';
    end if;
    return new;
  end if;
  if new.aplicado_moneda is not null then return new; end if;
  if new.adelanto_id is null then
    raise exception 'La venta está en dólares: registra el cobro con su moneda y tipo de cambio' using errcode = '22023';
  end if;
  select coalesce(sum(aplicado_moneda), 0), coalesce(sum(importe), 0) into v_aplicado, v_cobrado
  from public.ventas_taller_cobros where venta_id = new.venta_id;
  new.aplicado_moneda := case when new.importe >= v_venta.total - v_cobrado
    then v_venta.total_moneda - v_aplicado
    else least(round(new.importe / v_venta.tipo_cambio, 2), v_venta.total_moneda - v_aplicado) end;
  if new.aplicado_moneda <= 0 then new.aplicado_moneda := 0.01; end if;
  return new;
end $$;
revoke all on function privado.cobro_venta_en_dolares() from public, anon, authenticated, service_role;
create trigger cobro_venta_en_dolares before insert on public.ventas_taller_cobros
  for each row execute function privado.cobro_venta_en_dolares();

create function public.registrar_cobro_moneda(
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
  if coalesce(p_medio, '') not in ('efectivo','tarjeta','transferencia','billetera') then
    raise exception 'Elige el medio de cobro' using errcode = '22023';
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

revoke all on function public.registrar_tipo_cambio(date, numeric, numeric, text, text),
  public.definir_moneda_cotizacion(uuid, text, date), public.definir_moneda_venta(uuid, text),
  public.registrar_cobro_moneda(uuid, uuid, text, numeric, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.registrar_tipo_cambio(date, numeric, numeric, text, text),
  public.definir_moneda_cotizacion(uuid, text, date), public.definir_moneda_venta(uuid, text),
  public.registrar_cobro_moneda(uuid, uuid, text, numeric, text, text)
  to authenticated;

-- ---------------------------------------------------------------------
-- 20261207080500_adelantos_yape_plin.sql
-- ---------------------------------------------------------------------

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
      ('20261207080000','adelantos'),
      ('20261207080100','estado_cuenta'),
      ('20261207080200','cuentas_por_cobrar'),
      ('20261207080300','fusion_clientes'),
      ('20261207080400','dolares'),
      ('20261207080500','adelantos_yape_plin');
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
