-- PT-27.4 · Varios propietarios por vehículo.
--   · propietarios_vehiculo guarda quién tiene el vehículo y desde/hasta cuándo: el propietario
--     principal (persona o empresa de flota) y, vigentes a la vez, conductores o encargados.
--   · vehiculos.cliente_id sigue siendo el propietario principal actual: las visitas nuevas,
--     los mantenimientos y los listados no cambian.
--   · Para que un cambio de propietario conserve el historial, las visitas y mantenimientos
--     dejan de exigir que su cliente sea el propietario actual (llave compuesta contra
--     vehiculos) y pasan a llaves simples a vehiculos y clientes. Cada visita conserva el
--     cliente que la trajo; un trigger exige que las visitas nuevas sean del propietario actual.
--   · Nada se borra: el vínculo se cierra con fecha «hasta» y motivo.

create table public.propietarios_vehiculo (
  id uuid primary key default gen_random_uuid(),
  vehiculo_id uuid not null references public.vehiculos(id),
  cliente_id uuid not null references public.clientes(id),
  relacion text not null default 'propietario' check (relacion in ('propietario', 'conductor', 'encargado')),
  principal boolean not null default false,
  desde date not null default ((now() at time zone 'America/Lima')::date),
  hasta date,
  motivo_fin text check (motivo_fin is null or length(motivo_fin) between 3 and 300),
  registrado timestamptz not null default now(),
  registrado_por uuid references public.perfiles(id),
  check (hasta is null or hasta >= desde),
  check (not principal or relacion = 'propietario')
);
create unique index propietarios_vehiculo_principal on public.propietarios_vehiculo(vehiculo_id)
  where principal and hasta is null;
create unique index propietarios_vehiculo_vigente on public.propietarios_vehiculo(vehiculo_id, cliente_id)
  where hasta is null;
create index propietarios_vehiculo_cliente_idx on public.propietarios_vehiculo(cliente_id);

-- El propietario actual de cada vehículo pasa a ser su principal, desde su primera visita.
insert into public.propietarios_vehiculo (vehiculo_id, cliente_id, relacion, principal, desde)
select v.id, v.cliente_id, 'propietario', true,
  coalesce(
    (select min((x.ingreso at time zone 'America/Lima')::date) from public.visitas x where x.vehiculo_id = v.id),
    (now() at time zone 'America/Lima')::date
  )
from public.vehiculos v;

alter table public.propietarios_vehiculo enable row level security;
revoke all on public.propietarios_vehiculo from public, anon, authenticated, service_role;
grant select on public.propietarios_vehiculo to authenticated;
create policy propietarios_vehiculo_lectura on public.propietarios_vehiculo for select to authenticated
  using ((select privado.rol_sistema()) in ('admin', 'vendedor', 'caja'));
create trigger auditoria_propietarios_vehiculo after insert or update or delete on public.propietarios_vehiculo
  for each row execute function privado.registrar_auditoria();

-- Las visitas y mantenimientos ya no se atan al propietario actual del vehículo.
-- Solo llave a vehiculos: otra llave a clientes haría de visitas (con su unique de visita,
-- vehículo y cliente) una tabla puente para la API y volvería ambiguos los embeds
-- vehiculos→clientes. Los clientes no se borran y el trigger valida el cliente al crear.
alter table public.visitas
  drop constraint visitas_vehiculo_id_cliente_id_fkey,
  add constraint visitas_vehiculo_fkey foreign key (vehiculo_id) references public.vehiculos(id);
alter table public.mantenimientos
  drop constraint mantenimientos_vehiculo_cliente_fkey,
  add constraint mantenimientos_vehiculo_fkey foreign key (vehiculo_id) references public.vehiculos(id);

-- Lo que garantizaba la llave compuesta al crear: la visita es del propietario actual.
create function privado.visita_del_propietario() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.cliente_id is distinct from (select v.cliente_id from public.vehiculos v where v.id = new.vehiculo_id) then
    raise exception 'La visita debe ser del propietario actual del vehículo' using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function privado.visita_del_propietario() from public, anon, authenticated, service_role;
create trigger visitas_del_propietario before insert or update of vehiculo_id, cliente_id on public.visitas
  for each row execute function privado.visita_del_propietario();

-- Todo vehículo nuevo (registro o importación) nace con su propietario principal.
create function privado.propietario_inicial() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.propietarios_vehiculo (vehiculo_id, cliente_id, relacion, principal, registrado_por)
  values (new.id, new.cliente_id, 'propietario', true,
    (select p.id from public.perfiles p where p.id = auth.uid()));
  return new;
end $$;
revoke all on function privado.propietario_inicial() from public, anon, authenticated, service_role;
create trigger vehiculos_propietario_inicial after insert on public.vehiculos
  for each row execute function privado.propietario_inicial();

create function privado.validar_vinculo(p_cliente uuid, p_desde date) returns date
language plpgsql stable security definer set search_path = '' as $$
declare v_hoy date := (now() at time zone 'America/Lima')::date;
begin
  if p_cliente is null or not exists (select 1 from public.clientes c where c.id = p_cliente and c.activo) then
    raise exception 'Elige un cliente activo' using errcode = '22023';
  end if;
  if p_desde is not null and (not isfinite(p_desde) or p_desde > v_hoy) then
    raise exception 'La fecha no puede ser futura' using errcode = '22023';
  end if;
  return coalesce(p_desde, v_hoy);
end $$;
revoke all on function privado.validar_vinculo(uuid, date) from public, anon, authenticated, service_role;

-- Reemplaza al propietario principal: cierra el vínculo anterior y conserva el historial.
create function public.cambiar_propietario_vehiculo(
  p_vehiculo uuid, p_cliente uuid, p_desde date, p_motivo text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_vehiculo public.vehiculos;
  v_actual public.propietarios_vehiculo;
  v_desde date;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_id uuid;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_vehiculo from public.vehiculos where id = p_vehiculo for update;
  if not found then
    raise exception 'Vehículo no encontrado' using errcode = '22023';
  end if;
  v_desde := privado.validar_vinculo(p_cliente, p_desde);
  if p_cliente = v_vehiculo.cliente_id then
    raise exception 'Ese cliente ya es el propietario principal' using errcode = '22023';
  end if;
  if length(v_motivo) not between 3 and 300 then
    raise exception 'Indica el motivo del cambio (compraventa, flota, corrección…)' using errcode = '22023';
  end if;
  if exists (select 1 from public.visitas x where x.vehiculo_id = p_vehiculo and x.salida is null) then
    raise exception 'Entrega la visita abierta antes de cambiar el propietario' using errcode = '22023';
  end if;
  select * into v_actual from public.propietarios_vehiculo
    where vehiculo_id = p_vehiculo and principal and hasta is null for update;
  if found and v_desde < v_actual.desde then
    raise exception 'La fecha del cambio no puede ser anterior a la del propietario actual (%)',
      to_char(v_actual.desde, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  update public.propietarios_vehiculo set hasta = v_desde, motivo_fin = v_motivo
    where vehiculo_id = p_vehiculo and hasta is null and (principal or cliente_id = p_cliente);
  insert into public.propietarios_vehiculo (vehiculo_id, cliente_id, relacion, principal, desde, registrado_por)
  values (p_vehiculo, p_cliente, 'propietario', true, v_desde, auth.uid())
  returning id into v_id;
  update public.vehiculos set cliente_id = p_cliente where id = p_vehiculo;
  return v_id;
end $$;

-- Agrega a quien maneja o tiene a cargo el vehículo (p. ej. el conductor de una flota).
create function public.vincular_cliente_vehiculo(
  p_vehiculo uuid, p_cliente uuid, p_relacion text, p_desde date
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_desde date;
  v_id uuid;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if not exists (select 1 from public.vehiculos where id = p_vehiculo) then
    raise exception 'Vehículo no encontrado' using errcode = '22023';
  end if;
  if coalesce(p_relacion, '') not in ('conductor', 'encargado') then
    raise exception 'Elige si es conductor o encargado' using errcode = '22023';
  end if;
  v_desde := privado.validar_vinculo(p_cliente, p_desde);
  perform 1 from public.vehiculos where id = p_vehiculo for update;
  if exists (
    select 1 from public.propietarios_vehiculo
    where vehiculo_id = p_vehiculo and cliente_id = p_cliente and hasta is null
  ) then
    raise exception 'Ese cliente ya está vinculado al vehículo' using errcode = '22023';
  end if;
  if (select count(*) from public.propietarios_vehiculo where vehiculo_id = p_vehiculo and hasta is null) >= 20 then
    raise exception 'El vehículo ya tiene 20 personas vinculadas' using errcode = '22023';
  end if;
  insert into public.propietarios_vehiculo (vehiculo_id, cliente_id, relacion, principal, desde, registrado_por)
  values (p_vehiculo, p_cliente, p_relacion, false, v_desde, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

-- Cierra el vínculo de un conductor o encargado; el principal solo se reemplaza.
create function public.desvincular_cliente_vehiculo(p_id uuid, p_motivo text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v public.propietarios_vehiculo;
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v from public.propietarios_vehiculo where id = p_id for update;
  if not found or v.hasta is not null then
    raise exception 'Vínculo no encontrado o ya cerrado' using errcode = '22023';
  end if;
  if v.principal then
    raise exception 'El propietario principal se reemplaza con «Cambiar propietario»' using errcode = '22023';
  end if;
  if length(v_motivo) not between 3 and 300 then
    raise exception 'Indica el motivo para cerrar el vínculo' using errcode = '22023';
  end if;
  update public.propietarios_vehiculo
    set hasta = greatest(v.desde, (now() at time zone 'America/Lima')::date), motivo_fin = v_motivo
    where id = p_id;
end $$;

revoke all on function public.cambiar_propietario_vehiculo(uuid, uuid, date, text),
  public.vincular_cliente_vehiculo(uuid, uuid, text, date),
  public.desvincular_cliente_vehiculo(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.cambiar_propietario_vehiculo(uuid, uuid, date, text),
  public.vincular_cliente_vehiculo(uuid, uuid, text, date),
  public.desvincular_cliente_vehiculo(uuid, text)
  to authenticated;
