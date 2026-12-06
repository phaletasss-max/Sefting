-- PT-22.2 · Cronómetro por mecánico.
--   · ot_tiempos: tramos de trabajo (tarea, mecánico, inicio, fin). Un mecánico tiene a lo sumo un
--     cronómetro activo (índice único parcial); pausar o terminar cierra el tramo.
--   · El mecánico asignado a la orden inicia, pausa y termina sus tareas desde el celular. Si la tarea
--     no tenía mecánico, queda a su nombre al iniciarla. Administración o ventas también pueden
--     terminar una tarea (por ejemplo, si el mecánico olvidó hacerlo).
--   · Si la orden sale de diagnóstico o reparación (espera repuestos, pasa a calidad, se cancela),
--     los cronómetros abiertos de sus tareas se cierran solos.
--   · Los tramos no se modifican salvo para cerrarlos una vez; nunca se borran.

create table public.ot_tiempos (
  id uuid primary key default gen_random_uuid(),
  tarea_id uuid not null references public.ot_tareas(id),
  mecanico_id uuid not null references public.perfiles(id),
  inicio timestamptz not null default now(),
  fin timestamptz,
  cerrado_por text check (cerrado_por in ('pausa', 'terminada', 'orden')),
  check (fin is null or fin >= inicio),
  check ((fin is null) = (cerrado_por is null))
);
create unique index ot_tiempos_un_activo on public.ot_tiempos (mecanico_id) where fin is null;
create index ot_tiempos_tarea on public.ot_tiempos (tarea_id, inicio);
create index ot_tiempos_inicio on public.ot_tiempos (inicio);
alter table public.ot_tiempos enable row level security;
revoke all on public.ot_tiempos from public, anon, authenticated, service_role;
grant select on public.ot_tiempos to authenticated;
create policy ot_tiempos_lectura on public.ot_tiempos for select to authenticated using (
  (select privado.rol_sistema()) in ('admin', 'vendedor')
  or ((select privado.rol_sistema()) = 'mecanico' and mecanico_id = (select auth.uid()))
);
create trigger auditoria_ot_tiempos after insert or update or delete on public.ot_tiempos
  for each row execute function privado.registrar_auditoria();

create function privado.ot_tiempos_proteger() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' or old.fin is not null
     or (new.tarea_id, new.mecanico_id, new.inicio) is distinct from (old.tarea_id, old.mecanico_id, old.inicio) then
    raise exception 'Los tiempos registrados no se modifican ni se borran' using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function privado.ot_tiempos_proteger() from public, anon, authenticated, service_role;
create trigger ot_tiempos_proteger before update or delete on public.ot_tiempos
  for each row execute function privado.ot_tiempos_proteger();

-- Al salir la orden del trabajo activo, se cierran sus cronómetros.
create function privado.ot_cerrar_tiempos() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.estado is distinct from old.estado and new.estado not in ('en_diagnostico', 'en_reparacion') then
    update public.ot_tiempos t set fin = now(), cerrado_por = 'orden'
    from public.ot_tareas ta where ta.id = t.tarea_id and ta.orden_id = new.id and t.fin is null;
  end if;
  return null;
end $$;
revoke all on function privado.ot_cerrar_tiempos() from public, anon, authenticated, service_role;
create trigger ordenes_trabajo_cerrar_tiempos after update of estado on public.ordenes_trabajo
  for each row execute function privado.ot_cerrar_tiempos();

-- ---------------------------------------------------------------- Cronómetro
create function public.iniciar_tarea_ot(p_tarea uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_tarea public.ot_tareas;
  v_estado text;
  v_activa text;
begin
  if coalesce(privado.rol_sistema(), '') <> 'mecanico' then
    raise exception 'Solo el mecánico registra su tiempo' using errcode = '42501';
  end if;
  select * into v_tarea from public.ot_tareas where id = p_tarea for update;
  if not found or not privado.mecanico_asignado(v_tarea.orden_id, auth.uid()) then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if v_tarea.mecanico_id is not null and v_tarea.mecanico_id <> auth.uid() then
    raise exception 'La tarea está asignada a otro mecánico' using errcode = '22023';
  end if;
  if v_tarea.estado not in ('pendiente', 'en_curso') then
    raise exception 'La tarea ya está terminada o anulada' using errcode = '22023';
  end if;
  select estado into v_estado from public.ordenes_trabajo where id = v_tarea.orden_id;
  if v_estado not in ('en_diagnostico', 'en_reparacion') then
    raise exception 'La orden no está en diagnóstico ni en reparación' using errcode = '22023';
  end if;
  select ta.descripcion into v_activa from public.ot_tiempos t join public.ot_tareas ta on ta.id = t.tarea_id
  where t.mecanico_id = auth.uid() and t.fin is null;
  if found then
    raise exception 'Ya tienes un cronómetro activo en «%». Páusalo antes de iniciar otro', v_activa
      using errcode = '22023';
  end if;
  insert into public.ot_tiempos (tarea_id, mecanico_id) values (p_tarea, auth.uid());
  update public.ot_tareas set estado = 'en_curso', mecanico_id = auth.uid() where id = p_tarea;
end $$;

create function public.pausar_tarea_ot(p_tarea uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') <> 'mecanico' then
    raise exception 'Solo el mecánico registra su tiempo' using errcode = '42501';
  end if;
  update public.ot_tiempos set fin = now(), cerrado_por = 'pausa'
  where tarea_id = p_tarea and mecanico_id = auth.uid() and fin is null;
  if not found then
    raise exception 'No tienes un cronómetro activo en esta tarea' using errcode = '22023';
  end if;
end $$;

create function public.terminar_tarea_ot(p_tarea uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := coalesce(privado.rol_sistema(), '');
  v_tarea public.ot_tareas;
begin
  if v_rol not in ('admin', 'vendedor', 'mecanico') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_tarea from public.ot_tareas where id = p_tarea for update;
  if not found or (v_rol = 'mecanico' and not privado.mecanico_asignado(v_tarea.orden_id, auth.uid())) then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if v_rol = 'mecanico' and v_tarea.mecanico_id is not null and v_tarea.mecanico_id <> auth.uid() then
    raise exception 'La tarea está asignada a otro mecánico' using errcode = '22023';
  end if;
  if v_tarea.estado not in ('pendiente', 'en_curso') then
    raise exception 'La tarea ya está terminada o anulada' using errcode = '22023';
  end if;
  update public.ot_tiempos set fin = now(), cerrado_por = 'terminada' where tarea_id = p_tarea and fin is null;
  update public.ot_tareas set estado = 'terminada', terminada = now(),
    mecanico_id = coalesce(mecanico_id, case when v_rol = 'mecanico' then auth.uid() end)
  where id = p_tarea;
  perform privado.registrar_evento_ot(v_tarea.orden_id, 'nota', 'Tarea terminada: ' || v_tarea.descripcion);
end $$;

-- Tareas abiertas del mecánico con el tiempo que ya lleva cada una y su cronómetro activo.
create function public.mis_tareas_erp()
returns table (id uuid, orden_id uuid, visita_id uuid, codigo text, placa text, descripcion text,
  minutos_estandar integer, estado text, segundos_reales bigint, activo_desde timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') <> 'mecanico' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return query
    select ta.id, o.id, o.visita_id, o.codigo, o.placa, ta.descripcion, ta.minutos_estandar, ta.estado,
      coalesce((select sum(extract(epoch from coalesce(t.fin, now()) - t.inicio))::bigint
                from public.ot_tiempos t where t.tarea_id = ta.id and t.mecanico_id = auth.uid()), 0),
      (select t.inicio from public.ot_tiempos t where t.tarea_id = ta.id and t.mecanico_id = auth.uid()
         and t.fin is null)
    from public.ot_tareas ta
    join public.ordenes_trabajo o on o.id = ta.orden_id
    join public.visitas v on v.id = o.visita_id
    where ta.estado in ('pendiente', 'en_curso') and v.salida is null
      and (ta.mecanico_id = auth.uid() or (ta.mecanico_id is null and privado.mecanico_asignado(o.id, auth.uid())))
      and o.estado in ('en_diagnostico', 'en_reparacion', 'esperando_repuestos', 'pendiente')
    order by o.codigo, ta.creada;
end $$;

revoke all on function public.iniciar_tarea_ot(uuid), public.pausar_tarea_ot(uuid), public.terminar_tarea_ot(uuid),
  public.mis_tareas_erp() from public, anon, service_role;
grant execute on function public.iniciar_tarea_ot(uuid), public.pausar_tarea_ot(uuid), public.terminar_tarea_ot(uuid),
  public.mis_tareas_erp() to authenticated;
