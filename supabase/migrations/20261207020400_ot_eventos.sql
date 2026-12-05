-- PT-21.4 · Línea de tiempo de la orden de trabajo (bitácora inmutable).
--   · ot_eventos guarda cada hecho de la orden con usuario y hora: apertura, cambio de estado
--     (con su nota), asignación de mecánicos, bahía y fecha prometida, cotización, cobro, actas
--     y notas. La escriben triggers sobre las tablas existentes, así cualquier camino (avanzar_visita,
--     cambiar_estado_ot, cotizaciones, caja) queda registrado sin reescribir esas funciones.
--   · No se edita ni se borra: un trigger lo impide incluso a las funciones de la base.
--   · El mecánico ve la línea de tiempo de sus órdenes sin cotizaciones ni cobros (sin importes).
--   · Las órdenes anteriores reciben sus hechos conocidos con su fecha original y sin usuario,
--     marcados como «registro anterior a la bitácora»; no se inventan transiciones.

create table public.ot_eventos (
  id uuid primary key default gen_random_uuid(),
  orden_id uuid not null references public.ordenes_trabajo(id),
  tipo text not null check (tipo in ('apertura', 'estado', 'asignacion', 'ubicacion', 'cotizacion', 'cobro',
    'acta', 'nota')),
  estado_anterior text,
  estado_nuevo text,
  detalle text not null default '' check (length(detalle) <= 600),
  actor_id uuid references public.perfiles(id),
  registrado timestamptz not null default now(),
  historico boolean not null default false
);
create index ot_eventos_orden on public.ot_eventos (orden_id, registrado, id);

alter table public.ot_eventos enable row level security;
revoke all on public.ot_eventos from public, anon, authenticated, service_role;
grant select on public.ot_eventos to authenticated;
create policy ot_eventos_lectura on public.ot_eventos for select to authenticated using (
  (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
  or ((select privado.rol_sistema()) = 'mecanico' and tipo not in ('cotizacion', 'cobro')
      and privado.mecanico_de_ot(orden_id))
);
create trigger auditoria_ot_eventos after insert or update or delete on public.ot_eventos
  for each row execute function privado.registrar_auditoria();

create function privado.ot_eventos_inmutables() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'La línea de tiempo de la orden no se modifica ni se borra' using errcode = '22023';
end $$;
revoke all on function privado.ot_eventos_inmutables() from public, anon, authenticated, service_role;
create trigger ot_eventos_inmutables before update or delete on public.ot_eventos
  for each row execute function privado.ot_eventos_inmutables();
create trigger ot_eventos_sin_vaciar before truncate on public.ot_eventos
  for each statement execute function privado.ot_eventos_inmutables();

create function privado.registrar_evento_ot(p_orden uuid, p_tipo text, p_detalle text,
  p_anterior text default null, p_nuevo text default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.ot_eventos (orden_id, tipo, estado_anterior, estado_nuevo, detalle, actor_id)
  select p_orden, p_tipo, p_anterior, p_nuevo, left(coalesce(p_detalle, ''), 600), p.id
  from (select 1) x left join public.perfiles p on p.id = auth.uid();
$$;
revoke all on function privado.registrar_evento_ot(uuid, text, text, text, text)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------- Hechos de la orden
create function privado.ot_evento_orden() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_nota text;
  v_bahia text;
begin
  if tg_op = 'INSERT' then
    perform privado.registrar_evento_ot(new.id, 'apertura', 'Orden ' || new.codigo || ' abierta con el ingreso del vehículo',
      null, new.estado);
    return null;
  end if;
  if new.estado is distinct from old.estado then
    v_nota := nullif(current_setting('sefting.ot_nota', true), '');
    perform set_config('sefting.ot_nota', '', true);
    perform privado.registrar_evento_ot(new.id, 'estado',
      case when new.estado = 'cancelado' then 'Motivo: ' || new.motivo_cancelacion else coalesce(v_nota, '') end,
      old.estado, new.estado);
  end if;
  if (new.bahia_id, new.fecha_prometida) is distinct from (old.bahia_id, old.fecha_prometida) then
    select nombre into v_bahia from public.bahias where id = new.bahia_id;
    perform privado.registrar_evento_ot(new.id, 'ubicacion',
      'Bahía: ' || coalesce(v_bahia, 'sin asignar') || ' · Fecha prometida: ' ||
      coalesce(to_char(new.fecha_prometida at time zone 'America/Lima', 'DD/MM/YYYY HH24:MI'), 'sin fecha'));
  end if;
  if btrim(new.descripcion) <> '' and new.descripcion is distinct from old.descripcion then
    perform privado.registrar_evento_ot(new.id, 'nota', 'Instrucciones de trabajo: ' || new.descripcion);
  end if;
  return null;
end $$;
revoke all on function privado.ot_evento_orden() from public, anon, authenticated, service_role;
create trigger ordenes_trabajo_eventos after insert or update on public.ordenes_trabajo
  for each row execute function privado.ot_evento_orden();

create function privado.ot_evento_mecanico() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_nombre text;
begin
  select nombre into v_nombre from public.perfiles where id = new.mecanico_id;
  if tg_op = 'INSERT' then
    perform privado.registrar_evento_ot(new.orden_id, 'asignacion',
      'Asignado: ' || v_nombre || case when new.responsable then ' (responsable)' else '' end);
  elsif new.retirado is not null and old.retirado is null then
    perform privado.registrar_evento_ot(new.orden_id, 'asignacion', 'Retirado de la orden: ' || v_nombre);
  elsif new.responsable and not old.responsable then
    perform privado.registrar_evento_ot(new.orden_id, 'asignacion', 'Responsable: ' || v_nombre);
  end if;
  return null;
end $$;
revoke all on function privado.ot_evento_mecanico() from public, anon, authenticated, service_role;
create trigger ot_mecanicos_eventos after insert or update on public.ot_mecanicos
  for each row execute function privado.ot_evento_mecanico();

create function privado.ot_evento_cotizacion() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_orden uuid;
begin
  if new.visita_id is null or (tg_op = 'UPDATE' and new.estado is not distinct from old.estado) then
    return null;
  end if;
  select id into v_orden from public.ordenes_trabajo where visita_id = new.visita_id;
  if v_orden is not null then
    perform privado.registrar_evento_ot(v_orden, 'cotizacion',
      'Cotización ' || new.codigo || ' v' || new.version || ': ' || new.estado ||
      ' · Total S/ ' || to_char(new.total, 'FM999999990.00') ||
      case when new.estado = 'rechazada' and new.motivo_rechazo is not null then ' · ' || new.motivo_rechazo else '' end);
  end if;
  return null;
end $$;
revoke all on function privado.ot_evento_cotizacion() from public, anon, authenticated, service_role;
create trigger cotizaciones_erp_eventos_ot after insert or update on public.cotizaciones_erp
  for each row execute function privado.ot_evento_cotizacion();

create function privado.ot_evento_cobro() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_orden uuid;
begin
  select o.id into v_orden from public.ventas_taller v join public.ordenes_trabajo o on o.visita_id = v.visita_id
  where v.id = new.venta_id;
  if v_orden is not null then
    perform privado.registrar_evento_ot(v_orden, 'cobro',
      'Cobro S/ ' || to_char(new.importe, 'FM999999990.00') || ' (' || new.medio || ')');
  end if;
  return null;
end $$;
revoke all on function privado.ot_evento_cobro() from public, anon, authenticated, service_role;
create trigger ventas_taller_cobros_eventos_ot after insert on public.ventas_taller_cobros
  for each row execute function privado.ot_evento_cobro();

create function privado.ot_evento_acta() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_orden uuid;
begin
  select id into v_orden from public.ordenes_trabajo where visita_id = new.visita_id;
  if v_orden is not null then
    perform privado.registrar_evento_ot(v_orden, 'acta',
      case new.tipo when 'ingreso' then 'Acta de ingreso registrada' else 'Acta de salida y conformidad registrada' end
      || ' · ' || new.kilometraje || ' km');
  end if;
  return null;
end $$;
revoke all on function privado.ot_evento_acta() from public, anon, authenticated, service_role;
create trigger actas_eventos_ot after insert on public.actas
  for each row execute function privado.ot_evento_acta();

-- ---------------------------------------------------------------- Notas
create function public.agregar_nota_ot(p_orden uuid, p_nota text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := coalesce(privado.rol_sistema(), '');
  v_nota text := btrim(coalesce(p_nota, ''));
begin
  if v_rol not in ('admin', 'vendedor', 'mecanico') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_nota) not between 2 and 500 then
    raise exception 'Escribe una nota de 2 a 500 caracteres' using errcode = '22023';
  end if;
  perform 1 from public.ordenes_trabajo where id = p_orden;
  if not found then
    raise exception 'Orden de trabajo no encontrada' using errcode = '22023';
  end if;
  if v_rol = 'mecanico' and not privado.mecanico_de_ot(p_orden) then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  perform privado.registrar_evento_ot(p_orden, 'nota', v_nota);
end $$;
revoke all on function public.agregar_nota_ot(uuid, text) from public, anon, service_role;
grant execute on function public.agregar_nota_ot(uuid, text) to authenticated;

-- Nombres de quienes aparecen en las líneas de tiempo (ventas y caja no leen perfiles).
create function public.nombres_actores_ot(p_ids uuid[]) returns table (id uuid, nombre text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.nombre from public.perfiles p
  where privado.rol_sistema() is not null and cardinality(p_ids) <= 100 and p.id = any (p_ids)
    and exists (select 1 from public.ot_eventos e where e.actor_id = p.id)
$$;
revoke all on function public.nombres_actores_ot(uuid[]) from public, anon, service_role;
grant execute on function public.nombres_actores_ot(uuid[]) to authenticated;

-- ---------------------------------------------------------------- Órdenes anteriores
insert into public.ot_eventos (orden_id, tipo, estado_nuevo, detalle, registrado, historico)
select o.id, 'apertura', null, 'Ingreso del vehículo (registro anterior a la bitácora)', v.ingreso, true
from public.ordenes_trabajo o join public.visitas v on v.id = o.visita_id;

insert into public.ot_eventos (orden_id, tipo, detalle, registrado, historico)
select o.id, 'acta',
  case a.tipo when 'ingreso' then 'Acta de ingreso registrada' else 'Acta de salida y conformidad registrada' end
    || ' · ' || a.kilometraje || ' km (registro anterior a la bitácora)', a.registrada, true
from public.actas a join public.ordenes_trabajo o on o.visita_id = a.visita_id;

insert into public.ot_eventos (orden_id, tipo, detalle, registrado, historico)
select o.id, 'cotizacion', 'Cotización ' || q.codigo || ' registrada (registro anterior a la bitácora)', q.creada, true
from public.cotizaciones_erp q join public.ordenes_trabajo o on o.visita_id = q.visita_id;

insert into public.ot_eventos (orden_id, tipo, detalle, registrado, historico)
select o.id, 'cobro', 'Cobro S/ ' || to_char(c.importe, 'FM999999990.00') || ' (' || c.medio ||
  ') (registro anterior a la bitácora)', c.registrado, true
from public.ventas_taller_cobros c join public.ventas_taller v on v.id = c.venta_id
join public.ordenes_trabajo o on o.visita_id = v.visita_id;

insert into public.ot_eventos (orden_id, tipo, estado_nuevo, detalle, registrado, historico)
select o.id, 'estado', o.estado, 'Estado al iniciar la bitácora', o.estado_desde, true
from public.ordenes_trabajo o;
