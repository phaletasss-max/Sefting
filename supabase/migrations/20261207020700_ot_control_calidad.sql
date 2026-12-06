-- PT-23.1 · Checklist de calidad antes de Terminado.
--   · control_calidad_puntos: plantilla de puntos de control (administración la edita; la pantalla
--     completa de configuración es PT-11).
--   · registrar_control_calidad: quien controla (administración o ventas) revisa todos los puntos
--     activos y firma con su usuario. Si todo está conforme, la orden pasa a Terminado; si algún
--     punto falla, vuelve a En reparación con lo que hay que corregir. Cada control queda guardado
--     y no se modifica.
--   · Regla en la base: la visita no pasa de «en_proceso» a «listo» (orden Terminada) sin un
--     control aprobado vigente, sea cual sea el camino (avanzar_visita o cambiar_estado_ot).

create table public.control_calidad_puntos (
  id uuid primary key default gen_random_uuid(),
  orden integer not null default 0,
  descripcion text not null unique check (length(btrim(descripcion)) between 3 and 160),
  activo boolean not null default true
);
insert into public.control_calidad_puntos (orden, descripcion) values
  (1, 'Trabajos solicitados realizados'),
  (2, 'Sin fugas de aceite, refrigerante ni combustible'),
  (3, 'Pernos, tuercas y abrazaderas ajustados'),
  (4, 'Niveles de fluidos correctos'),
  (5, 'Tablero sin luces de falla encendidas'),
  (6, 'Prueba de ruta o de funcionamiento realizada'),
  (7, 'Herramientas y trapos retirados del vehículo'),
  (8, 'Vehículo limpio: volante, asiento y tapiz sin grasa');

alter table public.control_calidad_puntos enable row level security;
revoke all on public.control_calidad_puntos from public, anon, authenticated, service_role;
grant select on public.control_calidad_puntos to authenticated;
create policy control_calidad_puntos_lectura on public.control_calidad_puntos for select to authenticated
  using ((select privado.rol_sistema()) is not null);
create trigger auditoria_control_calidad_puntos after insert or update or delete on public.control_calidad_puntos
  for each row execute function privado.registrar_auditoria();

create table public.ot_controles_calidad (
  id uuid primary key default gen_random_uuid(),
  orden_id uuid not null references public.ordenes_trabajo(id),
  resultado text not null check (resultado in ('aprobado', 'rechazado')),
  items jsonb not null check (jsonb_typeof(items) = 'array'),
  observacion text check (observacion is null or length(observacion) between 1 and 500),
  controlado_por uuid not null references public.perfiles(id),
  firmante_nombre text not null,
  registrado timestamptz not null default now()
);
create index ot_controles_calidad_orden on public.ot_controles_calidad (orden_id, registrado);
alter table public.ot_controles_calidad enable row level security;
revoke all on public.ot_controles_calidad from public, anon, authenticated, service_role;
grant select on public.ot_controles_calidad to authenticated;
create policy ot_controles_calidad_lectura on public.ot_controles_calidad for select to authenticated using (
  (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
  or ((select privado.rol_sistema()) = 'mecanico' and privado.mecanico_de_ot(orden_id))
);
create trigger auditoria_ot_controles_calidad after insert or update or delete on public.ot_controles_calidad
  for each row execute function privado.registrar_auditoria();
create function privado.ot_controles_calidad_inmutables() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'El control de calidad registrado no se modifica ni se borra' using errcode = '22023';
end $$;
revoke all on function privado.ot_controles_calidad_inmutables() from public, anon, authenticated, service_role;
create trigger ot_controles_calidad_inmutables before update or delete on public.ot_controles_calidad
  for each row execute function privado.ot_controles_calidad_inmutables();
create trigger ot_controles_calidad_sin_truncar before truncate on public.ot_controles_calidad
  for each statement execute function privado.ot_controles_calidad_inmutables();

alter table public.ordenes_trabajo add column calidad_aprobada_id uuid references public.ot_controles_calidad(id);

-- Volver a reparación invalida el control aprobado.
create function privado.ot_calidad_vigente() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.estado in ('en_reparacion', 'esperando_repuestos') and old.estado is distinct from new.estado then
    new.calidad_aprobada_id := null;
  end if;
  return new;
end $$;
revoke all on function privado.ot_calidad_vigente() from public, anon, authenticated, service_role;
create trigger ordenes_trabajo_calidad_vigente before update of estado on public.ordenes_trabajo
  for each row execute function privado.ot_calidad_vigente();

-- Sin control aprobado, la orden no queda Terminada (una orden cancelada la rechaza su propio trigger).
create function privado.exigir_control_calidad() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.estado = 'en_proceso' and new.estado = 'listo' and not exists (
      select 1 from public.ordenes_trabajo o where o.visita_id = new.id
        and (o.calidad_aprobada_id is not null or o.cancelada is not null)) then
    raise exception 'Registra el control de calidad completo y firmado antes de terminar la orden'
      using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function privado.exigir_control_calidad() from public, anon, authenticated, service_role;
create trigger visitas_exigir_control_calidad before update of estado on public.visitas
  for each row execute function privado.exigir_control_calidad();

-- ---------------------------------------------------------------- Registrar el control
create function public.registrar_control_calidad(p_orden uuid, p_items jsonb, p_observacion text, p_firma boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := coalesce(privado.rol_sistema(), '');
  v_orden public.ordenes_trabajo;
  v_visita public.visitas;
  v_observacion text := nullif(btrim(coalesce(p_observacion, '')), '');
  v_items jsonb := '[]'::jsonb;
  v_punto public.control_calidad_puntos;
  v_item jsonb;
  v_fallas text[] := '{}';
  v_nota text;
  v_id uuid;
  v_resultado text;
begin
  if v_rol not in ('admin', 'vendedor') then
    raise exception 'Solo administración o ventas registran el control de calidad' using errcode = '42501';
  end if;
  if p_firma is distinct from true then
    raise exception 'Confirma con tu firma que revisaste el vehículo' using errcode = '22023';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or length(v_observacion) > 500 then
    raise exception 'Revisa los puntos del control de calidad' using errcode = '22023';
  end if;
  select * into v_orden from public.ordenes_trabajo where id = p_orden for update;
  if not found then
    raise exception 'Orden de trabajo no encontrada' using errcode = '22023';
  end if;
  select * into v_visita from public.visitas where id = v_orden.visita_id for update;
  if v_visita.estado <> 'en_proceso' or v_orden.estado not in ('en_reparacion', 'control_calidad') then
    raise exception 'La orden % no está lista para el control de calidad', v_orden.codigo using errcode = '22023';
  end if;
  if (select count(*) from jsonb_array_elements(p_items)) <>
     (select count(*) from public.control_calidad_puntos where activo) then
    raise exception 'Completa todos los puntos del control de calidad' using errcode = '22023';
  end if;
  for v_punto in select * from public.control_calidad_puntos where activo order by orden, descripcion loop
    select e into v_item from jsonb_array_elements(p_items) e where e->>'punto_id' = v_punto.id::text limit 1;
    if v_item is null or jsonb_typeof(v_item->'ok') is distinct from 'boolean' then
      raise exception 'Completa todos los puntos del control de calidad' using errcode = '22023';
    end if;
    v_nota := nullif(btrim(coalesce(v_item->>'nota', '')), '');
    if length(v_nota) > 300 then
      raise exception 'La nota de cada punto admite hasta 300 caracteres' using errcode = '22023';
    end if;
    if not (v_item->>'ok')::boolean then
      if v_nota is null then
        raise exception 'Describe qué falla en «%»', v_punto.descripcion using errcode = '22023';
      end if;
      v_fallas := v_fallas || (v_punto.descripcion || ': ' || v_nota);
    end if;
    v_items := v_items || jsonb_build_array(jsonb_build_object('punto_id', v_punto.id,
      'descripcion', v_punto.descripcion, 'ok', (v_item->>'ok')::boolean, 'nota', v_nota));
  end loop;

  v_resultado := case when cardinality(v_fallas) = 0 then 'aprobado' else 'rechazado' end;
  insert into public.ot_controles_calidad (orden_id, resultado, items, observacion, controlado_por, firmante_nombre)
  select p_orden, v_resultado, v_items, v_observacion, p.id, p.nombre from public.perfiles p where p.id = auth.uid()
  returning id into v_id;

  if v_resultado = 'aprobado' then
    if v_orden.estado = 'en_reparacion' then
      perform set_config('sefting.ot_nota', 'Pasa a control de calidad', true);
      update public.ordenes_trabajo set estado = 'control_calidad', estado_desde = now() where id = p_orden;
    end if;
    update public.ordenes_trabajo set calidad_aprobada_id = v_id where id = p_orden;
    perform set_config('sefting.ot_nota', 'Control de calidad aprobado' ||
      coalesce(': ' || v_observacion, ''), true);
    perform public.avanzar_visita(jsonb_build_object('id', v_visita.id, 'estado', 'listo'));
  else
    perform set_config('sefting.ot_nota', 'Control de calidad observado. Corregir: ' ||
      array_to_string(v_fallas, '; '), true);
    if v_orden.estado = 'control_calidad' then
      update public.ordenes_trabajo set estado = 'en_reparacion', estado_desde = now() where id = p_orden;
    else
      perform privado.registrar_evento_ot(p_orden, 'nota', current_setting('sefting.ot_nota', true));
      perform set_config('sefting.ot_nota', '', true);
    end if;
  end if;
  return v_resultado;
end $$;

-- ---------------------------------------------------------------- Plantilla
create function public.guardar_punto_calidad(p_id uuid, p_descripcion text, p_orden integer, p_activo boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_descripcion text := btrim(coalesce(p_descripcion, ''));
  v_id uuid;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Solo administración edita los puntos de control' using errcode = '42501';
  end if;
  if length(v_descripcion) not between 3 and 160 or p_orden is null or p_orden not between 0 and 999
     or p_activo is null then
    raise exception 'Escribe el punto de control (3 a 160 caracteres) y su orden (0 a 999)' using errcode = '22023';
  end if;
  if exists (select 1 from public.control_calidad_puntos where lower(descripcion) = lower(v_descripcion)
             and id is distinct from p_id) then
    raise exception 'Ese punto de control ya existe' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.control_calidad_puntos (descripcion, orden, activo) values (v_descripcion, p_orden, p_activo)
    returning id into v_id;
  else
    update public.control_calidad_puntos set descripcion = v_descripcion, orden = p_orden, activo = p_activo
    where id = p_id returning id into v_id;
    if v_id is null then
      raise exception 'Punto de control no encontrado' using errcode = '22023';
    end if;
  end if;
  if not exists (select 1 from public.control_calidad_puntos where activo) then
    raise exception 'Deja al menos un punto de control activo' using errcode = '22023';
  end if;
  return v_id;
end $$;

revoke all on function public.registrar_control_calidad(uuid, jsonb, text, boolean),
  public.guardar_punto_calidad(uuid, text, integer, boolean) from public, anon, service_role;
grant execute on function public.registrar_control_calidad(uuid, jsonb, text, boolean),
  public.guardar_punto_calidad(uuid, text, integer, boolean) to authenticated;
