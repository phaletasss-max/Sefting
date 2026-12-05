-- PT-21.3 · Bahía o ubicación, fecha prometida y varios mecánicos por orden.
--   · bahias: patio, bahía 1, bahía 2, elevador y lavado (se administran en PT-11). Una bahía
--     «exclusiva» recibe un solo vehículo a la vez; el patio recibe varios.
--   · La orden guarda su bahía y la fecha prometida al cliente; vencida = fecha pasada sin terminar.
--   · ot_mecanicos: varios mecánicos por orden y uno responsable. Quitar a un mecánico lo marca
--     como retirado (nada se borra). El responsable es también operador_id de la orden y de la
--     visita, así avanzar_visita y la lectura del mecánico siguen funcionando.

create table public.bahias (
  id uuid primary key default gen_random_uuid(),
  nombre text not null unique check (length(btrim(nombre)) between 2 and 40),
  orden integer not null default 0,
  exclusiva boolean not null default true,
  activo boolean not null default true
);
insert into public.bahias (nombre, orden, exclusiva) values
  ('Patio', 1, false), ('Bahía 1', 2, true), ('Bahía 2', 3, true), ('Elevador', 4, true), ('Lavado', 5, true);

alter table public.bahias enable row level security;
revoke all on public.bahias from public, anon, authenticated, service_role;
grant select on public.bahias to authenticated;
create policy bahias_lectura on public.bahias for select to authenticated
  using ((select privado.rol_sistema()) is not null);
create trigger auditoria_bahias after insert or update or delete on public.bahias
  for each row execute function privado.registrar_auditoria();

alter table public.ordenes_trabajo
  add column bahia_id uuid references public.bahias(id),
  add column fecha_prometida timestamptz;

create table public.ot_mecanicos (
  id uuid primary key default gen_random_uuid(),
  orden_id uuid not null references public.ordenes_trabajo(id),
  mecanico_id uuid not null references public.perfiles(id),
  responsable boolean not null default false,
  asignado timestamptz not null default now(),
  asignado_por uuid references public.perfiles(id),
  retirado timestamptz,
  retirado_por uuid references public.perfiles(id),
  check (retirado is null or retirado >= asignado),
  check (not (responsable and retirado is not null))
);
create unique index ot_mecanicos_activo on public.ot_mecanicos (orden_id, mecanico_id) where retirado is null;
create unique index ot_mecanicos_responsable on public.ot_mecanicos (orden_id) where responsable;
create index ot_mecanicos_mecanico on public.ot_mecanicos (mecanico_id) where retirado is null;

-- Los responsables actuales pasan a la lista de mecánicos de su orden.
insert into public.ot_mecanicos (orden_id, mecanico_id, responsable, asignado)
select o.id, o.operador_id, true, o.creada from public.ordenes_trabajo o where o.operador_id is not null;

alter table public.ot_mecanicos enable row level security;
revoke all on public.ot_mecanicos from public, anon, authenticated, service_role;
grant select on public.ot_mecanicos to authenticated;
create trigger auditoria_ot_mecanicos after insert or update or delete on public.ot_mecanicos
  for each row execute function privado.registrar_auditoria();

-- ---------------------------------------------------------------- Quién trabaja la orden
create or replace function privado.mecanico_de_ot(p_orden uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ot_mecanicos m
                 where m.orden_id = p_orden and m.mecanico_id = auth.uid() and m.retirado is null)
    or exists (select 1 from public.ordenes_trabajo o where o.id = p_orden and o.operador_id = auth.uid())
$$;
revoke all on function privado.mecanico_de_ot(uuid) from public, anon, authenticated, service_role;
grant execute on function privado.mecanico_de_ot(uuid) to authenticated;

create policy ot_mecanicos_lectura on public.ot_mecanicos for select to authenticated using (
  (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
  or ((select privado.rol_sistema()) = 'mecanico' and privado.mecanico_de_ot(orden_id))
);
-- Cada mecánico asignado (no solo el responsable) ve su orden.
drop policy ordenes_lectura on public.ordenes_trabajo;
create policy ordenes_lectura on public.ordenes_trabajo for select to authenticated using (
  (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
  or ((select privado.rol_sistema()) = 'mecanico' and privado.mecanico_de_ot(id))
);

-- El responsable que fija avanzar_visita al generar la orden entra en la lista.
create function privado.ot_responsable_en_lista() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.operador_id is null or new.operador_id is not distinct from old.operador_id then
    return null;
  end if;
  if exists (select 1 from public.ot_mecanicos where orden_id = new.id and mecanico_id = new.operador_id
             and responsable) then
    return null;
  end if;
  update public.ot_mecanicos set responsable = false where orden_id = new.id and responsable;
  update public.ot_mecanicos set responsable = true
  where orden_id = new.id and mecanico_id = new.operador_id and retirado is null;
  if not found then
    insert into public.ot_mecanicos (orden_id, mecanico_id, responsable, asignado_por)
    values (new.id, new.operador_id, true, auth.uid());
  end if;
  return null;
end $$;
revoke all on function privado.ot_responsable_en_lista() from public, anon, authenticated, service_role;
create trigger ordenes_trabajo_responsable after update of operador_id on public.ordenes_trabajo
  for each row execute function privado.ot_responsable_en_lista();

-- ---------------------------------------------------------------- Asignación de mecánicos
create function public.asignar_mecanicos_ot(p_orden uuid, p_mecanicos uuid[], p_responsable uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_orden public.ordenes_trabajo;
  v_visita public.visitas;
  v_lista uuid[] := coalesce((select array_agg(distinct m) from unnest(p_mecanicos) m where m is not null), '{}');
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_orden from public.ordenes_trabajo where id = p_orden for update;
  if not found then
    raise exception 'Orden de trabajo no encontrada' using errcode = '22023';
  end if;
  select * into v_visita from public.visitas where id = v_orden.visita_id for update;
  if v_visita.salida is not null or v_orden.estado in ('terminado', 'entregado', 'cancelado') then
    raise exception 'La orden % ya no admite cambios de mecánicos', v_orden.codigo using errcode = '22023';
  end if;
  if cardinality(v_lista) > 6 then
    raise exception 'Asigna hasta 6 mecánicos por orden' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_lista) m where not exists (
      select 1 from public.perfiles p where p.id = m and p.rol = 'mecanico' and p.activo)) then
    raise exception 'Selecciona mecánicos activos' using errcode = '22023';
  end if;
  if (cardinality(v_lista) = 0) <> (p_responsable is null)
     or (p_responsable is not null and not p_responsable = any (v_lista)) then
    raise exception 'Elige al responsable entre los mecánicos asignados' using errcode = '22023';
  end if;
  if p_responsable is null and v_visita.estado = 'en_proceso' then
    raise exception 'Una orden en curso necesita un mecánico responsable' using errcode = '22023';
  end if;

  update public.ot_mecanicos set responsable = false
  where orden_id = p_orden and responsable and mecanico_id is distinct from p_responsable;
  update public.ot_mecanicos set retirado = now(), retirado_por = auth.uid()
  where orden_id = p_orden and retirado is null and not (mecanico_id = any (v_lista));
  insert into public.ot_mecanicos (orden_id, mecanico_id, asignado_por)
  select p_orden, m, auth.uid() from unnest(v_lista) m
  where not exists (select 1 from public.ot_mecanicos x where x.orden_id = p_orden and x.mecanico_id = m
                    and x.retirado is null);
  update public.ot_mecanicos set responsable = true
  where orden_id = p_orden and mecanico_id = p_responsable and retirado is null and not responsable;
  update public.ordenes_trabajo set operador_id = p_responsable
  where id = p_orden and operador_id is distinct from p_responsable;
  update public.visitas set operador_id = p_responsable
  where id = v_visita.id and operador_id is distinct from p_responsable;
end $$;

-- ---------------------------------------------------------------- Bahía y fecha prometida
create function public.ubicar_ot(p_orden uuid, p_bahia uuid, p_fecha_prometida timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_orden public.ordenes_trabajo;
  v_visita public.visitas;
  v_bahia public.bahias;
  v_ocupa text;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_orden from public.ordenes_trabajo where id = p_orden for update;
  if not found then
    raise exception 'Orden de trabajo no encontrada' using errcode = '22023';
  end if;
  select * into v_visita from public.visitas where id = v_orden.visita_id;
  if v_visita.salida is not null then
    raise exception 'El vehículo de la orden % ya salió del taller', v_orden.codigo using errcode = '22023';
  end if;
  if p_bahia is not null and p_bahia is distinct from v_orden.bahia_id then
    select * into v_bahia from public.bahias where id = p_bahia and activo for update;
    if not found then
      raise exception 'Selecciona una bahía activa' using errcode = '22023';
    end if;
    if v_bahia.exclusiva then
      select o.codigo || ' (' || o.placa || ')' into v_ocupa
      from public.ordenes_trabajo o join public.visitas v on v.id = o.visita_id
      where o.bahia_id = p_bahia and o.id <> p_orden and v.salida is null
      limit 1;
      if v_ocupa is not null then
        raise exception '% está ocupada por la orden %', v_bahia.nombre, v_ocupa using errcode = '22023';
      end if;
    end if;
  end if;
  if p_fecha_prometida is not null and p_fecha_prometida is distinct from v_orden.fecha_prometida
     and (p_fecha_prometida < v_visita.ingreso or p_fecha_prometida > now() + interval '1 year') then
    raise exception 'La fecha prometida debe ser posterior al ingreso y dentro de un año' using errcode = '22023';
  end if;
  update public.ordenes_trabajo set bahia_id = p_bahia, fecha_prometida = p_fecha_prometida
  where id = p_orden and (bahia_id, fecha_prometida) is distinct from (p_bahia, p_fecha_prometida);
end $$;

-- ---------------------------------------------------------------- Tablero con bahías y mecánicos
create or replace function public.tablero_taller_erp() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'total_abiertas', (select count(*) from public.visitas where salida is null),
    'total_entregadas', (select count(*) from public.visitas where salida is not null),
    'bahias', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'nombre', b.nombre, 'exclusiva', b.exclusiva,
          'ocupada_por', (select jsonb_agg(jsonb_build_object('visita_id', o.visita_id, 'codigo', o.codigo,
                'placa', o.placa) order by o.numero)
              from public.ordenes_trabajo o join public.visitas v on v.id = o.visita_id
              where o.bahia_id = b.id and v.salida is null))
        order by b.orden, b.nombre)
      from public.bahias b where b.activo
    ), '[]'::jsonb),
    'abiertas', coalesce((
      select jsonb_agg(f order by f.ingreso, f.visita_id) from (
        select v.id as visita_id, o.id as orden_id, o.codigo, ve.placa, o.estado, v.estado as estado_visita,
          v.ingreso, v.salida, o.estado_desde, o.bahia_id, b.nombre as bahia, o.fecha_prometida,
          (o.fecha_prometida < now() and o.estado not in ('terminado', 'entregado', 'cancelado')) as vencida,
          coalesce((select jsonb_agg(p.nombre order by m.responsable desc, p.nombre)
            from public.ot_mecanicos m join public.perfiles p on p.id = m.mecanico_id
            where m.orden_id = o.id and m.retirado is null), '[]'::jsonb) as mecanicos
        from public.visitas v
        join public.ordenes_trabajo o on o.visita_id = v.id
        join public.vehiculos ve on ve.id = v.vehiculo_id
        left join public.bahias b on b.id = o.bahia_id
        where v.salida is null
        order by v.ingreso, v.id limit 120
      ) f
    ), '[]'::jsonb),
    'entregadas', coalesce((
      select jsonb_agg(f order by f.salida desc, f.visita_id) from (
        select v.id as visita_id, o.id as orden_id, o.codigo, ve.placa, o.estado, v.estado as estado_visita,
          v.ingreso, v.salida, o.estado_desde, null::uuid as bahia_id, null::text as bahia,
          o.fecha_prometida, false as vencida, '[]'::jsonb as mecanicos
        from public.visitas v
        join public.ordenes_trabajo o on o.visita_id = v.id
        join public.vehiculos ve on ve.id = v.vehiculo_id
        where v.salida is not null
        order by v.salida desc, v.id limit 20
      ) f
    ), '[]'::jsonb)
  );
end $$;

revoke all on function public.asignar_mecanicos_ot(uuid, uuid[], uuid), public.ubicar_ot(uuid, uuid, timestamptz)
  from public, anon, service_role;
grant execute on function public.asignar_mecanicos_ot(uuid, uuid[], uuid), public.ubicar_ot(uuid, uuid, timestamptz)
  to authenticated;
