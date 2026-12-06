-- PT-02.2 · Almacenes administrables: alta, edición y desactivación (solo admin), con sede y
-- responsable. El código del almacén es el que guardan los movimientos y no cambia.

create table public.almacenes (
  id uuid primary key,
  codigo text not null unique check (codigo ~ '^[A-Za-z0-9._-]{1,40}$'),
  nombre text not null check (length(btrim(nombre)) between 2 and 80),
  sede_id uuid references public.sedes(id),
  responsable_id uuid references public.perfiles(id),
  activo boolean not null default true,
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now()
);

alter table public.almacenes enable row level security;
revoke all on public.almacenes from public, anon, authenticated, service_role;
grant select on public.almacenes to authenticated;
create policy almacenes_lectura on public.almacenes for select to authenticated
  using ((select privado.rol_sistema()) in ('admin', 'vendedor', 'caja'));
create trigger auditoria_almacenes after insert or update on public.almacenes
  for each row execute function privado.registrar_auditoria();

-- Los almacenes que ya existen: los importados y los que tienen movimientos; si no hay ninguno,
-- el principal (como hacía almacenes_stock_erp).
insert into public.almacenes (id, codigo, nombre)
select gen_random_uuid(), a.id, case when a.id = 'principal' then 'Principal' else a.id end
from (
  select almacen_legacy_id as id from public.existencias where length(btrim(almacen_legacy_id)) > 0
  union select almacen from public.saldos_stock_erp
  union select almacen from public.movimientos_stock_erp
) a
where a.id ~ '^[A-Za-z0-9._-]{1,40}$';
insert into public.almacenes (id, codigo, nombre)
select gen_random_uuid(), 'principal', 'Principal' where not exists (select 1 from public.almacenes);

-- Desde aquí los almacenes operativos son los activos de la tabla.
create or replace function privado.almacenes_stock_erp() returns table(id text)
language sql stable set search_path = '' as $$
  select a.codigo from public.almacenes a where a.activo;
$$;

-- Una importación que trae un almacén nuevo lo da de alta con su código.
create function privado.asegurar_almacen_existencias() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.almacen_legacy_id ~ '^[A-Za-z0-9._-]{1,40}$' then
    insert into public.almacenes (id, codigo, nombre)
    values (gen_random_uuid(), new.almacen_legacy_id, new.almacen_legacy_id)
    on conflict (codigo) do nothing;
  end if;
  return new;
end $$;
create trigger asegurar_almacen_existencias before insert or update on public.existencias
  for each row execute function privado.asegurar_almacen_existencias();

create function privado.validar_almacen_erp(p_nombre text, p_sede uuid, p_responsable uuid) returns void
language plpgsql stable set search_path = '' as $$
begin
  if coalesce(length(btrim(p_nombre)), 0) not between 2 and 80 then
    raise exception 'El nombre del almacén debe tener entre 2 y 80 caracteres' using errcode = '22023';
  end if;
  if p_sede is not null and not exists (select 1 from public.sedes s where s.id = p_sede and s.activo) then
    raise exception 'Elige una sede activa' using errcode = '22023';
  end if;
  if p_responsable is not null and not exists (
    select 1 from public.perfiles p where p.id = p_responsable and p.activo
  ) then
    raise exception 'Elige un responsable activo' using errcode = '22023';
  end if;
end $$;

create function public.crear_almacen_erp(
  p_id uuid, p_codigo text, p_nombre text, p_sede uuid, p_responsable uuid
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_codigo text := upper(btrim(coalesce(p_codigo, '')));
  v_existente public.almacenes;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or v_codigo !~ '^[A-Z0-9._-]{1,40}$' then
    raise exception 'El código del almacén admite de 1 a 40 letras, números, punto, guion o guion bajo'
      using errcode = '22023';
  end if;
  perform privado.validar_almacen_erp(p_nombre, p_sede, p_responsable);
  select * into v_existente from public.almacenes where id = p_id;
  if found then
    if v_existente.codigo = v_codigo then return p_id; end if;
    raise exception 'La solicitud ya se usó para otro almacén' using errcode = '22023';
  end if;
  if exists (select 1 from public.almacenes a where lower(a.codigo) = lower(v_codigo)) then
    raise exception 'Ya existe un almacén con el código %', v_codigo using errcode = '22023';
  end if;
  insert into public.almacenes (id, codigo, nombre, sede_id, responsable_id)
  values (p_id, v_codigo, btrim(p_nombre), p_sede, p_responsable);
  return p_id;
end $$;

create function public.editar_almacen_erp(
  p_id uuid, p_nombre text, p_sede uuid, p_responsable uuid
) returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  perform privado.validar_almacen_erp(p_nombre, p_sede, p_responsable);
  update public.almacenes set nombre = btrim(p_nombre), sede_id = p_sede, responsable_id = p_responsable,
    actualizado = now()
  where id = p_id and (nombre, sede_id, responsable_id) is distinct from (btrim(p_nombre), p_sede, p_responsable);
  if not found and not exists (select 1 from public.almacenes where id = p_id) then
    raise exception 'Almacén no encontrado' using errcode = '22023';
  end if;
  return p_id;
end $$;

-- Un almacén con stock no se desactiva: primero se transfiere o ajusta su saldo.
create function public.cambiar_estado_almacen_erp(p_id uuid, p_activo boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_almacen public.almacenes;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_activo is null then
    raise exception 'Indica si el almacén queda activo' using errcode = '22023';
  end if;
  select * into v_almacen from public.almacenes where id = p_id for update;
  if not found then
    raise exception 'Almacén no encontrado' using errcode = '22023';
  end if;
  if v_almacen.activo = p_activo then return p_id; end if;
  if not p_activo then
    perform pg_advisory_xact_lock(202611300002);
    if exists (select 1 from public.saldos_stock_erp s where s.almacen = v_almacen.codigo and s.cantidad <> 0) then
      raise exception 'El almacén % tiene stock: transfiérelo o ajústalo antes de desactivarlo', v_almacen.nombre
        using errcode = '22023';
    end if;
    if (select count(*) from public.almacenes a where a.activo) <= 1 then
      raise exception 'Debe quedar al menos un almacén activo' using errcode = '22023';
    end if;
  end if;
  update public.almacenes set activo = p_activo, actualizado = now() where id = p_id;
  return p_id;
end $$;

-- Listado para la administración de almacenes, con su saldo.
create function public.listar_almacenes_erp()
returns table(id uuid, codigo text, nombre text, sede_id uuid, sede text, responsable_id uuid,
  responsable text, activo boolean, productos bigint, unidades numeric)
language sql stable security definer set search_path = '' as $$
  select a.id, a.codigo, a.nombre, a.sede_id, s.nombre, a.responsable_id, p.nombre, a.activo,
    (select count(*) from public.saldos_stock_erp x where x.almacen = a.codigo and x.cantidad <> 0),
    coalesce((select sum(x.cantidad) from public.saldos_stock_erp x where x.almacen = a.codigo), 0)
  from public.almacenes a
  left join public.sedes s on s.id = a.sede_id
  left join public.perfiles p on p.id = a.responsable_id
  where (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
  order by a.activo desc, a.nombre, a.codigo;
$$;

revoke all on function privado.asegurar_almacen_existencias(),
  privado.validar_almacen_erp(text, uuid, uuid),
  public.crear_almacen_erp(uuid, text, text, uuid, uuid), public.editar_almacen_erp(uuid, text, uuid, uuid),
  public.cambiar_estado_almacen_erp(uuid, boolean), public.listar_almacenes_erp()
  from public, anon, authenticated, service_role;
grant execute on function public.crear_almacen_erp(uuid, text, text, uuid, uuid),
  public.editar_almacen_erp(uuid, text, uuid, uuid), public.cambiar_estado_almacen_erp(uuid, boolean),
  public.listar_almacenes_erp()
  to authenticated;
