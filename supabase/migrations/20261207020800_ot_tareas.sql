-- PT-22.1 · Tareas de la orden de trabajo con tiempo estándar.
--   · tiempos_estandar: minutos estándar de cada servicio del catálogo (productos de tipo «servicio»).
--     Va en su propia tabla para no tocar el catálogo importado; administración lo fija.
--   · ot_tareas: tareas de la orden (descripción, servicio, mecánico, minutos estándar y estado).
--     Ventas o administración las agregan; si eligen un servicio, se copian su nombre y su tiempo
--     estándar. Una tarea mal registrada se anula con motivo, nunca se borra.

create table public.tiempos_estandar (
  id uuid primary key default gen_random_uuid(),
  producto_id text not null unique references public.productos(legacy_id),
  minutos integer not null check (minutos between 1 and 6000),
  actualizado timestamptz not null default now(),
  actualizado_por uuid references public.perfiles(id)
);
alter table public.tiempos_estandar enable row level security;
revoke all on public.tiempos_estandar from public, anon, authenticated, service_role;
grant select on public.tiempos_estandar to authenticated;
create policy tiempos_estandar_lectura on public.tiempos_estandar for select to authenticated
  using ((select privado.rol_sistema()) in ('admin', 'vendedor'));
create trigger auditoria_tiempos_estandar after insert or update or delete on public.tiempos_estandar
  for each row execute function privado.registrar_auditoria();

create table public.ot_tareas (
  id uuid primary key default gen_random_uuid(),
  orden_id uuid not null references public.ordenes_trabajo(id),
  descripcion text not null check (length(btrim(descripcion)) between 3 and 240),
  producto_id text references public.productos(legacy_id),
  mecanico_id uuid references public.perfiles(id),
  minutos_estandar integer not null check (minutos_estandar between 1 and 6000),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'en_curso', 'terminada', 'anulada')),
  creada timestamptz not null default now(),
  creada_por uuid references public.perfiles(id),
  terminada timestamptz,
  anulada timestamptz,
  anulada_por uuid references public.perfiles(id),
  motivo_anulacion text,
  check ((estado = 'terminada') = (terminada is not null)),
  check ((estado = 'anulada') = (anulada is not null and motivo_anulacion is not null))
);
create index ot_tareas_orden on public.ot_tareas (orden_id, creada);
create index ot_tareas_mecanico on public.ot_tareas (mecanico_id) where estado in ('pendiente', 'en_curso');
alter table public.ot_tareas enable row level security;
revoke all on public.ot_tareas from public, anon, authenticated, service_role;
grant select on public.ot_tareas to authenticated;
create policy ot_tareas_lectura on public.ot_tareas for select to authenticated using (
  (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
  or ((select privado.rol_sistema()) = 'mecanico' and privado.mecanico_de_ot(orden_id))
);
create trigger auditoria_ot_tareas after insert or update or delete on public.ot_tareas
  for each row execute function privado.registrar_auditoria();

-- La orden admite tareas mientras no esté terminada, entregada ni cancelada.
create function privado.orden_admite_tareas(p_orden uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ordenes_trabajo o join public.visitas v on v.id = o.visita_id
    where o.id = p_orden and v.salida is null
      and o.estado in ('pendiente', 'en_diagnostico', 'en_reparacion', 'esperando_repuestos', 'control_calidad'));
$$;
revoke all on function privado.orden_admite_tareas(uuid) from public, anon, authenticated, service_role;

-- El mecánico de una tarea debe estar asignado (vigente) a la orden.
create function privado.mecanico_asignado(p_orden uuid, p_mecanico uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ot_mecanicos m where m.orden_id = p_orden and m.mecanico_id = p_mecanico
      and m.retirado is null)
    or exists (select 1 from public.ordenes_trabajo o where o.id = p_orden and o.operador_id = p_mecanico);
$$;
revoke all on function privado.mecanico_asignado(uuid, uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------- Tiempo estándar del catálogo
create function public.fijar_tiempo_estandar(p_producto text, p_minutos integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Solo administración fija el tiempo estándar de los servicios' using errcode = '42501';
  end if;
  if p_minutos is null or p_minutos not between 1 and 6000 then
    raise exception 'El tiempo estándar va de 1 a 6000 minutos' using errcode = '22023';
  end if;
  if not exists (select 1 from public.productos where legacy_id = p_producto and tipo = 'servicio') then
    raise exception 'Elige un servicio del catálogo' using errcode = '22023';
  end if;
  insert into public.tiempos_estandar (producto_id, minutos, actualizado_por)
  values (p_producto, p_minutos, auth.uid())
  on conflict (producto_id) do update
    set minutos = excluded.minutos, actualizado = now(), actualizado_por = excluded.actualizado_por;
end $$;

-- Servicios activos con su tiempo estándar (para elegirlos al crear tareas y para fijar tiempos).
create function public.servicios_tiempo_estandar_erp()
returns table (id text, nombre text, categoria text, minutos integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return query
    select p.legacy_id, p.nombre, p.categoria, t.minutos
    from public.productos p left join public.tiempos_estandar t on t.producto_id = p.legacy_id
    where p.tipo = 'servicio' and p.activo
    order by p.nombre, p.legacy_id
    limit 1000;
end $$;

-- ---------------------------------------------------------------- Tareas
create function public.agregar_tarea_ot(p_orden uuid, p_descripcion text, p_producto text, p_mecanico uuid,
  p_minutos integer) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_descripcion text := nullif(btrim(coalesce(p_descripcion, '')), '');
  v_producto public.productos;
  v_minutos integer := p_minutos;
  v_id uuid;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Solo administración o ventas agregan tareas' using errcode = '42501';
  end if;
  perform 1 from public.ordenes_trabajo where id = p_orden for update;
  if not found then
    raise exception 'Orden de trabajo no encontrada' using errcode = '22023';
  end if;
  if not privado.orden_admite_tareas(p_orden) then
    raise exception 'La orden ya no admite tareas' using errcode = '22023';
  end if;
  if nullif(p_producto, '') is not null then
    select * into v_producto from public.productos where legacy_id = p_producto and tipo = 'servicio' and activo;
    if not found then
      raise exception 'Elige un servicio activo del catálogo' using errcode = '22023';
    end if;
    v_descripcion := coalesce(v_descripcion, v_producto.nombre);
    if v_minutos is null then
      select minutos into v_minutos from public.tiempos_estandar where producto_id = p_producto;
    end if;
  end if;
  if v_descripcion is null or length(v_descripcion) not between 3 and 240 then
    raise exception 'Describe la tarea (3 a 240 caracteres)' using errcode = '22023';
  end if;
  if v_minutos is null or v_minutos not between 1 and 6000 then
    raise exception 'Indica el tiempo estándar de la tarea (1 a 6000 minutos)' using errcode = '22023';
  end if;
  if p_mecanico is not null and not privado.mecanico_asignado(p_orden, p_mecanico) then
    raise exception 'El mecánico de la tarea debe estar asignado a la orden' using errcode = '22023';
  end if;
  insert into public.ot_tareas (orden_id, descripcion, producto_id, mecanico_id, minutos_estandar, creada_por)
  values (p_orden, v_descripcion, v_producto.legacy_id, p_mecanico, v_minutos, auth.uid())
  returning id into v_id;
  perform privado.registrar_evento_ot(p_orden, 'nota',
    'Tarea agregada: ' || v_descripcion || ' (' || v_minutos || ' min estándar)');
  return v_id;
end $$;

create function public.actualizar_tarea_ot(p_tarea uuid, p_mecanico uuid, p_minutos integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_tarea public.ot_tareas;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Solo administración o ventas cambian las tareas' using errcode = '42501';
  end if;
  select * into v_tarea from public.ot_tareas where id = p_tarea for update;
  if not found then
    raise exception 'Tarea no encontrada' using errcode = '22023';
  end if;
  if v_tarea.estado not in ('pendiente', 'en_curso') or not privado.orden_admite_tareas(v_tarea.orden_id) then
    raise exception 'La tarea ya no se puede cambiar' using errcode = '22023';
  end if;
  if p_minutos is null or p_minutos not between 1 and 6000 then
    raise exception 'Indica el tiempo estándar de la tarea (1 a 6000 minutos)' using errcode = '22023';
  end if;
  if p_mecanico is not null and not privado.mecanico_asignado(v_tarea.orden_id, p_mecanico) then
    raise exception 'El mecánico de la tarea debe estar asignado a la orden' using errcode = '22023';
  end if;
  update public.ot_tareas set mecanico_id = p_mecanico, minutos_estandar = p_minutos where id = p_tarea;
end $$;

create function public.anular_tarea_ot(p_tarea uuid, p_motivo text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_tarea public.ot_tareas;
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Solo administración o ventas anulan tareas' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo de la anulación (3 a 240 caracteres)' using errcode = '22023';
  end if;
  select * into v_tarea from public.ot_tareas where id = p_tarea for update;
  if not found then
    raise exception 'Tarea no encontrada' using errcode = '22023';
  end if;
  if v_tarea.estado = 'anulada' then
    raise exception 'La tarea ya está anulada' using errcode = '22023';
  end if;
  if v_tarea.estado = 'terminada' or not privado.orden_admite_tareas(v_tarea.orden_id) then
    raise exception 'La tarea ya no se puede anular' using errcode = '22023';
  end if;
  update public.ot_tareas set estado = 'anulada', anulada = now(), anulada_por = auth.uid(),
    motivo_anulacion = v_motivo where id = p_tarea;
  perform privado.registrar_evento_ot(v_tarea.orden_id, 'nota',
    'Tarea anulada: ' || v_tarea.descripcion || ' · ' || v_motivo);
end $$;

revoke all on function public.fijar_tiempo_estandar(text, integer), public.servicios_tiempo_estandar_erp(),
  public.agregar_tarea_ot(uuid, text, text, uuid, integer),
  public.actualizar_tarea_ot(uuid, uuid, integer),
  public.anular_tarea_ot(uuid, text) from public, anon, service_role;
grant execute on function public.fijar_tiempo_estandar(text, integer), public.servicios_tiempo_estandar_erp(),
  public.agregar_tarea_ot(uuid, text, text, uuid, integer),
  public.actualizar_tarea_ot(uuid, uuid, integer),
  public.anular_tarea_ot(uuid, text) to authenticated;
