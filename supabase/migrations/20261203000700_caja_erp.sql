create table public.caja_turnos (
  id uuid primary key,
  operador_id uuid not null references public.perfiles(id),
  apertura numeric(12,2) not null check (apertura >= 0),
  abierta timestamptz not null default now(),
  cerrada timestamptz,
  cerrada_por uuid references public.perfiles(id),
  efectivo_esperado_cierre numeric,
  efectivo_contado numeric(12,2) check (efectivo_contado >= 0),
  diferencia numeric generated always as (efectivo_contado - efectivo_esperado_cierre) stored,
  check (
    (cerrada is null and cerrada_por is null and efectivo_contado is null and efectivo_esperado_cierre is null)
    or (cerrada is not null and cerrada_por is not null and efectivo_contado is not null and efectivo_esperado_cierre is not null)
  )
);

create unique index caja_turnos_uno_abierto on public.caja_turnos (operador_id) where cerrada is null;
create index caja_turnos_recientes on public.caja_turnos (abierta desc, id);

create table public.caja_movimientos (
  id uuid primary key,
  turno_id uuid not null references public.caja_turnos(id),
  tipo text not null check (tipo in ('ingreso','retiro')),
  importe numeric(12,2) not null check (importe > 0),
  concepto text not null check (length(concepto) between 3 and 200),
  registrado timestamptz not null default now(),
  registrado_por uuid not null references public.perfiles(id)
);

create index caja_movimientos_turno on public.caja_movimientos (turno_id, registrado desc);
alter table public.ventas_taller_cobros add column turno_caja_id uuid references public.caja_turnos(id);
create index ventas_taller_cobros_turno_caja on public.ventas_taller_cobros (turno_caja_id) where turno_caja_id is not null;

alter table public.caja_turnos enable row level security;
alter table public.caja_movimientos enable row level security;
revoke all on public.caja_turnos, public.caja_movimientos from public, anon, authenticated, service_role;
grant select on public.caja_turnos, public.caja_movimientos to authenticated;

create policy lectura_turnos_caja on public.caja_turnos for select to authenticated using (
  (select privado.rol_sistema()) = 'admin'
  or ((select privado.rol_sistema()) = 'caja' and operador_id = (select auth.uid()))
);
create policy lectura_movimientos_caja on public.caja_movimientos for select to authenticated using (
  exists (select 1 from public.caja_turnos t where t.id = turno_id)
);

create trigger auditoria_caja_turnos after insert or update on public.caja_turnos
  for each row execute function privado.registrar_auditoria();
create trigger auditoria_caja_movimientos after insert on public.caja_movimientos
  for each row execute function privado.registrar_auditoria();

create view public.resumen_turnos_caja with (security_invoker = true) as
select t.*, p.nombre as operador,
  cobros.efectivo as cobros_efectivo, cobros.otros as cobros_otros_medios,
  cobros.cantidad as cantidad_cobros,
  mov.ingresos as ingresos_efectivo, mov.retiros as retiros_efectivo,
  mov.cantidad as cantidad_movimientos,
  coalesce(t.efectivo_esperado_cierre, t.apertura + cobros.efectivo + mov.ingresos - mov.retiros) as efectivo_esperado
from public.caja_turnos t
join public.perfiles p on p.id = t.operador_id
cross join lateral (
  select coalesce(sum(importe) filter (where medio = 'efectivo'), 0) as efectivo,
    coalesce(sum(importe) filter (where medio <> 'efectivo'), 0) as otros,
    count(*) as cantidad
  from public.ventas_taller_cobros c where c.turno_caja_id = t.id
) cobros
cross join lateral (
  select coalesce(sum(importe) filter (where tipo = 'ingreso'), 0) as ingresos,
    coalesce(sum(importe) filter (where tipo = 'retiro'), 0) as retiros,
    count(*) as cantidad
  from public.caja_movimientos m where m.turno_id = t.id
) mov;
revoke all on public.resumen_turnos_caja from public, anon, authenticated, service_role;
grant select on public.resumen_turnos_caja to authenticated;

create function privado.bloquear_caja(p_operador uuid) returns void
language sql set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('sefting.caja:' || p_operador::text, 0));
$$;
revoke all on function privado.bloquear_caja(uuid) from public, anon, authenticated, service_role;

create function privado.asignar_turno_a_cobro() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.bloquear_caja(new.registrado_por);
  select id into new.turno_caja_id from public.caja_turnos
  where operador_id = new.registrado_por and cerrada is null;
  return new;
end $$;
revoke all on function privado.asignar_turno_a_cobro() from public, anon, authenticated, service_role;
create trigger asignar_turno_caja_a_cobro before insert on public.ventas_taller_cobros
  for each row execute function privado.asignar_turno_a_cobro();

create function public.abrir_turno_caja(p_id uuid, p_apertura numeric) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_operador uuid := auth.uid();
  v_resultado public.caja_turnos;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or p_apertura is null or p_apertura not between 0 and 9999999999.99 or scale(p_apertura) > 2 then
    raise exception 'Efectivo de apertura inválido' using errcode = '22023';
  end if;

  perform privado.bloquear_caja(v_operador);
  select * into v_resultado from public.caja_turnos where id = p_id;
  if found then
    if v_resultado.operador_id = v_operador and v_resultado.apertura = p_apertura then
      return p_id;
    end if;
    raise exception 'Identificador de apertura ya utilizado' using errcode = '22023';
  end if;
  if exists (select 1 from public.caja_turnos where operador_id = v_operador and cerrada is null) then
    raise exception 'Ya tienes un turno abierto' using errcode = '22023';
  end if;
  insert into public.caja_turnos (id, operador_id, apertura) values (p_id, v_operador, p_apertura);
  return p_id;
end $$;

create function public.registrar_movimiento_caja(
  p_id uuid, p_turno uuid, p_tipo text, p_importe numeric, p_concepto text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_turno public.caja_turnos;
  v_movimiento public.caja_movimientos;
  v_concepto text := btrim(coalesce(p_concepto, ''));
  v_esperado numeric;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or coalesce(p_tipo, '') not in ('ingreso','retiro')
    or p_importe is null or p_importe not between 0.01 and 9999999999.99 or scale(p_importe) > 2
    or length(v_concepto) not between 3 and 200 then
    raise exception 'Movimiento de efectivo inválido' using errcode = '22023';
  end if;

  perform privado.bloquear_caja(auth.uid());
  select * into v_turno from public.caja_turnos where id = p_turno and operador_id = auth.uid();
  if not found then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_movimiento from public.caja_movimientos where id = p_id;
  if found then
    if v_movimiento.turno_id = p_turno and v_movimiento.tipo = p_tipo
      and v_movimiento.importe = p_importe and v_movimiento.concepto = v_concepto then
      return p_id;
    end if;
    raise exception 'Identificador de movimiento ya utilizado' using errcode = '22023';
  end if;
  if v_turno.cerrada is not null then
    raise exception 'El turno ya está cerrado' using errcode = '22023';
  end if;
  if p_tipo = 'retiro' then
    select efectivo_esperado into strict v_esperado from public.resumen_turnos_caja where id = p_turno;
    if p_importe > v_esperado then
      raise exception 'El retiro excede el efectivo esperado' using errcode = '22023';
    end if;
  end if;
  insert into public.caja_movimientos (id, turno_id, tipo, importe, concepto, registrado_por)
  values (p_id, p_turno, p_tipo, p_importe, v_concepto, auth.uid());
  return p_id;
end $$;

create function public.cerrar_turno_caja(p_turno uuid, p_efectivo_contado numeric) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := coalesce(privado.rol_sistema(), '');
  v_operador uuid;
  v_turno public.caja_turnos;
  v_esperado numeric;
begin
  if v_rol not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_efectivo_contado is null or p_efectivo_contado not between 0 and 9999999999.99 or scale(p_efectivo_contado) > 2 then
    raise exception 'Efectivo contado inválido' using errcode = '22023';
  end if;

  select operador_id into v_operador from public.caja_turnos
  where id = p_turno and (v_rol = 'admin' or operador_id = auth.uid());
  if not found then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  perform privado.bloquear_caja(v_operador);
  select * into strict v_turno from public.caja_turnos where id = p_turno;
  if v_turno.cerrada is not null then
    if v_turno.efectivo_contado = p_efectivo_contado then return p_turno; end if;
    raise exception 'El turno ya está cerrado' using errcode = '22023';
  end if;

  select efectivo_esperado into strict v_esperado from public.resumen_turnos_caja where id = p_turno;
  update public.caja_turnos
  set cerrada = clock_timestamp(), cerrada_por = auth.uid(),
    efectivo_esperado_cierre = v_esperado, efectivo_contado = p_efectivo_contado
  where id = p_turno;
  return p_turno;
end $$;

revoke all on function public.abrir_turno_caja(uuid,numeric), public.registrar_movimiento_caja(uuid,uuid,text,numeric,text),
  public.cerrar_turno_caja(uuid,numeric) from public, anon, authenticated, service_role;
grant execute on function public.abrir_turno_caja(uuid,numeric), public.registrar_movimiento_caja(uuid,uuid,text,numeric,text),
  public.cerrar_turno_caja(uuid,numeric) to authenticated;
