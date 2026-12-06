-- PT-12.2 · Pantalla de permisos (Seguridad → Permisos).
--
-- Solo un administrador con 2FA (privado.rol_sistema() = 'admin') cambia la matriz, acción por
-- acción, con motivo. Cada cambio deja:
--   * una fila en public.permisos_historial (rol, acción, antes, después, motivo, quién, cuándo);
--   * la fila de public.permisos_rol actualizada, con su rastro en public.auditoria.
-- Nada se borra: un permiso se quita poniendo permitido = false.
--
-- Reglas que no se pueden romper desde la pantalla:
--   * permisos.gestionar es solo del administrador: nadie se lo quita (el admin no puede dejarse
--     sin acceso a esta pantalla) ni se lo da a otro rol.
--   * Las acciones con `conectada = false` todavía usan el rol fijo en su función: cambiarlas
--     aquí no tendría efecto, así que se rechazan hasta que se conecten.

create table public.permisos_historial (
  id uuid primary key default gen_random_uuid(),
  rol text not null references public.roles_sistema(codigo),
  accion text not null references public.acciones_sistema(codigo),
  antes boolean not null,
  despues boolean not null,
  motivo text not null check (length(motivo) between 3 and 240),
  cambiado_por uuid not null references public.perfiles(id),
  cambiado_en timestamptz not null default now()
);
create index permisos_historial_fecha_idx on public.permisos_historial (cambiado_en desc);

alter table public.permisos_historial enable row level security;
revoke all on public.permisos_historial from public, anon, authenticated, service_role;
grant select on public.permisos_historial to authenticated;
create policy permisos_historial_lectura on public.permisos_historial for select to authenticated
  using ((select privado.rol_sistema()) = 'admin');
create trigger auditoria_permisos_historial after insert or update or delete on public.permisos_historial
  for each row execute function privado.registrar_auditoria();

-- Matriz completa e historial reciente, para la pantalla.
create function public.permisos_erp() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if privado.rol_sistema() is distinct from 'admin' or not privado.puede('permisos.gestionar') then
    raise exception 'Acceso denegado' using errcode = '42501', hint = 'permiso:permisos.gestionar';
  end if;
  return jsonb_build_object(
    'roles', coalesce((
      select jsonb_agg(jsonb_build_object('codigo', r.codigo, 'nombre', r.nombre) order by r.orden, r.codigo)
      from public.roles_sistema r
    ), '[]'::jsonb),
    'acciones', coalesce((
      select jsonb_agg(jsonb_build_object(
        'codigo', a.codigo, 'modulo', a.modulo, 'descripcion', a.descripcion, 'conectada', a.conectada,
        'roles', coalesce((
          select jsonb_agg(p.rol order by p.rol) from public.permisos_rol p
          where p.accion = a.codigo and p.permitido
        ), '[]'::jsonb)
      ) order by a.orden, a.codigo)
      from public.acciones_sistema a
    ), '[]'::jsonb),
    'historial', coalesce((
      select jsonb_agg(jsonb_build_object(
        'fecha', h.cambiado_en, 'rol', h.rol, 'accion', h.accion, 'antes', h.antes, 'despues', h.despues,
        'motivo', h.motivo, 'usuario', coalesce(u.nombre, 'Usuario')
      ) order by h.cambiado_en desc, h.id)
      from (
        select * from public.permisos_historial
        order by cambiado_en desc, id limit 30
      ) h
      left join public.perfiles u on u.id = h.cambiado_por
    ), '[]'::jsonb)
  );
end $$;

-- Fija qué roles tienen una acción. Devuelve cuántos roles cambiaron.
create function public.guardar_permisos_accion(p_accion text, p_roles text[], p_motivo text)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_accion public.acciones_sistema;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_fila public.permisos_rol;
  v_nuevo boolean;
  v_cambios integer := 0;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501', hint = 'permiso:permisos.gestionar';
  end if;
  perform privado.exigir_permiso('permisos.gestionar');
  select * into v_accion from public.acciones_sistema where codigo = p_accion;
  if not found then
    raise exception 'La acción indicada no existe' using errcode = '22023';
  end if;
  if not v_accion.conectada then
    raise exception 'Esta acción todavía usa un rol fijo; se podrá cambiar cuando se conecte a la matriz'
      using errcode = '22023';
  end if;
  if p_roles is null or cardinality(p_roles) > 20 or exists (
    select 1 from unnest(p_roles) r(codigo)
    where r.codigo is null or not exists (select 1 from public.roles_sistema s where s.codigo = r.codigo)
  ) then
    raise exception 'Alguno de los roles no existe' using errcode = '22023';
  end if;
  if p_accion = 'permisos.gestionar'
    and not (array['admin'] <@ p_roles and p_roles <@ array['admin']) then
    raise exception 'Solo el administrador cambia permisos: no se le puede quitar ni dar a otro rol'
      using errcode = '22023';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo del cambio (3 a 240 caracteres)' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('permisos:' || p_accion, 0));
  for v_fila in
    select * from public.permisos_rol where accion = p_accion order by rol collate "C" for update
  loop
    v_nuevo := v_fila.rol = any (p_roles);
    if v_nuevo is distinct from v_fila.permitido then
      update public.permisos_rol set permitido = v_nuevo, actualizado = now(), actualizado_por = auth.uid()
      where id = v_fila.id;
      insert into public.permisos_historial (rol, accion, antes, despues, motivo, cambiado_por)
      values (v_fila.rol, p_accion, v_fila.permitido, v_nuevo, v_motivo, auth.uid());
      v_cambios := v_cambios + 1;
    end if;
  end loop;
  return v_cambios;
end $$;

revoke all on function public.permisos_erp(), public.guardar_permisos_accion(text, text[], text)
  from public, anon, service_role;
grant execute on function public.permisos_erp(), public.guardar_permisos_accion(text, text[], text)
  to authenticated;
