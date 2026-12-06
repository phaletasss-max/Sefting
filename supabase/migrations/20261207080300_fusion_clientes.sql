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
