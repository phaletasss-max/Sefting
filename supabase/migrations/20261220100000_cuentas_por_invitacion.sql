-- PT-11.7 · Cuentas por invitación y administrador principal.
--   · El administrador principal (perfiles.es_raiz) es uno solo: invita, cambia roles, activa o
--     desactiva cuentas y decide si cada una usa Google Authenticator. Los demás administradores
--     operan el negocio, pero no administran accesos. Nadie puede quitarle su acceso.
--   · Una invitación es un enlace de un solo uso con vencimiento. Aquí solo se guarda la huella
--     SHA-256 del código: quien lea la base no puede usarlo.
--   · El rol y los permisos los fija la invitación; la persona nueva solo escribe sus datos.
--   · exige_2fa: verificación en dos pasos obligatoria para esa cuenta. Para el rol admin
--     siempre lo es, sin importar la marca.

alter table public.perfiles
  add column es_raiz boolean not null default false,
  add column exige_2fa boolean not null default false,
  add column telefono text check (telefono ~ '^[0-9+][0-9 -]{5,19}$');
create unique index perfiles_un_raiz on public.perfiles (es_raiz) where es_raiz;

-- El primer administrador registrado queda como principal.
update public.perfiles set es_raiz = true where id = (
  select p.id from public.perfiles p where p.rol = 'admin' and p.activo
  order by (select min(a.fecha) from public.auditoria a
    where a.tabla = 'perfiles' and a.registro_id = p.id and a.operacion = 'INSERT') nulls first, p.id
  limit 1);

create function privado.asignar_raiz() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.es_raiz := new.rol = 'admin' and new.activo
    and not exists (select 1 from public.perfiles p where p.es_raiz);
  return new;
end $$;
create trigger asignar_raiz before insert on public.perfiles
  for each row execute function privado.asignar_raiz();

create function privado.proteger_raiz() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.es_raiz and (new.rol <> 'admin' or not new.activo) then
    raise exception 'La cuenta principal no se desactiva ni cambia de rol' using errcode = '22023';
  end if;
  return new;
end $$;
create trigger proteger_raiz before update on public.perfiles
  for each row execute function privado.proteger_raiz();

create or replace function privado.rol_sistema() returns text
language sql stable security definer set search_path = '' as $$
  select p.rol from public.perfiles p
  where p.id = auth.uid() and p.activo and not p.debe_cambiar_password
    and (
      coalesce(auth.jwt()->>'aal', '') = 'aal2'
      or (p.rol <> 'admin' and not p.exige_2fa and not exists (
        select 1 from auth.mfa_factors f where f.user_id = p.id and f.status = 'verified'))
    )
$$;

create function privado.es_raiz_sistema() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(privado.rol_sistema() = 'admin', false)
    and exists (select 1 from public.perfiles p where p.id = auth.uid() and p.es_raiz)
$$;

drop policy perfiles_creacion on public.perfiles;
drop policy perfiles_edicion on public.perfiles;
create policy perfiles_creacion on public.perfiles for insert to authenticated
  with check ((select privado.es_raiz_sistema()) and id <> auth.uid());
create policy perfiles_edicion on public.perfiles for update to authenticated
  using ((select privado.es_raiz_sistema()) and id <> auth.uid())
  with check ((select privado.es_raiz_sistema()) and id <> auth.uid());
grant insert (telefono, exige_2fa), update (telefono, exige_2fa) on public.perfiles to authenticated;

-- ---------------------------------------------------------------- Invitaciones
create table public.invitaciones_cuenta_erp (
  id uuid primary key default gen_random_uuid(),
  huella text not null unique check (huella ~ '^[0-9a-f]{64}$'),
  nota text check (length(nota) between 2 and 120),
  correo text check (correo = lower(correo) and length(correo) <= 254),
  rol text not null check (rol in ('admin', 'vendedor', 'mecanico', 'caja', 'almacen')),
  sede_id uuid references public.sedes(id),
  max_descuento numeric(5,2) not null default 0 check (max_descuento between 0 and 100),
  exige_2fa boolean not null default true,
  vence timestamptz not null,
  creada timestamptz not null default now(),
  creada_por uuid not null references public.perfiles(id),
  usada timestamptz,
  usada_por uuid references public.perfiles(id),
  revocada timestamptz,
  check ((usada is null) = (usada_por is null)),
  check (usada is null or revocada is null),
  check (rol <> 'admin' or exige_2fa)
);
alter table public.invitaciones_cuenta_erp enable row level security;
revoke all on public.invitaciones_cuenta_erp from public, anon, authenticated, service_role;
grant select (id, nota, correo, rol, sede_id, max_descuento, exige_2fa, vence, creada, usada, usada_por, revocada)
  on public.invitaciones_cuenta_erp to authenticated;
create policy leer_invitaciones on public.invitaciones_cuenta_erp for select to authenticated
  using ((select privado.es_raiz_sistema()));

-- La auditoría no guarda la huella.
create function privado.auditar_invitacion() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.auditoria (actor_id, tabla, registro_id, operacion, antes, despues)
  values (coalesce(auth.uid(), new.usada_por), 'invitaciones_cuenta_erp', new.id, tg_op,
    case when tg_op = 'UPDATE' then to_jsonb(old) - 'huella' end, to_jsonb(new) - 'huella');
  return new;
end $$;
create trigger auditoria_invitaciones after insert or update on public.invitaciones_cuenta_erp
  for each row execute function privado.auditar_invitacion();

create function public.crear_invitacion_cuenta_erp(
  p_huella text, p_rol text, p_sede uuid, p_max_descuento numeric, p_exige_2fa boolean,
  p_correo text, p_nota text, p_horas integer
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_correo text := lower(nullif(btrim(coalesce(p_correo, '')), ''));
  v_nota text := nullif(btrim(coalesce(p_nota, '')), '');
  v_id uuid;
begin
  if not privado.es_raiz_sistema() then
    raise exception 'Solo el administrador principal crea accesos' using errcode = '42501';
  end if;
  if coalesce(p_rol, '') not in ('admin', 'vendedor', 'mecanico', 'caja', 'almacen') then
    raise exception 'Elige el rol de la cuenta' using errcode = '22023';
  end if;
  if coalesce(p_horas, 0) not in (24, 72, 168) then
    raise exception 'El enlace dura 1, 3 o 7 días' using errcode = '22023';
  end if;
  if coalesce(p_max_descuento, -1) not between 0 and 100 then
    raise exception 'El descuento máximo va de 0 a 100 %%' using errcode = '22023';
  end if;
  if v_correo is not null and (length(v_correo) > 254 or v_correo !~ '^[^@[:space:]]+@[^@[:space:]]+\.[a-z]{2,}$') then
    raise exception 'Revisa el correo' using errcode = '22023';
  end if;
  if length(v_nota) not between 2 and 120 then
    raise exception 'La nota tiene de 2 a 120 caracteres' using errcode = '22023';
  end if;
  if p_sede is not null and not exists (select 1 from public.sedes s where s.id = p_sede and s.activo) then
    raise exception 'Elige una sede activa' using errcode = '22023';
  end if;
  insert into public.invitaciones_cuenta_erp
    (huella, nota, correo, rol, sede_id, max_descuento, exige_2fa, vence, creada_por)
  values (p_huella, v_nota, v_correo, p_rol, p_sede, p_max_descuento,
    p_rol = 'admin' or coalesce(p_exige_2fa, true), now() + make_interval(hours => p_horas), auth.uid())
  returning id into v_id;
  return v_id;
end $$;

create function public.revocar_invitacion_cuenta_erp(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not privado.es_raiz_sistema() then
    raise exception 'Solo el administrador principal administra accesos' using errcode = '42501';
  end if;
  update public.invitaciones_cuenta_erp set revocada = now()
  where id = p_id and usada is null and revocada is null;
  if not found then
    raise exception 'La invitación ya se usó o ya estaba anulada' using errcode = '22023';
  end if;
  return true;
end $$;

-- Las dos siguientes solo las llama el servidor con la clave de servicio, porque la persona
-- todavía no tiene cuenta.
create function public.consultar_invitacion_cuenta_servicio(p_huella text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('rol', i.rol, 'correo', i.correo, 'exige_2fa', i.exige_2fa, 'vence', i.vence)
  from public.invitaciones_cuenta_erp i
  where i.huella = p_huella and i.usada is null and i.revocada is null and i.vence > now()
$$;

create function public.usar_invitacion_cuenta_servicio(
  p_huella text, p_usuario uuid, p_correo text, p_nombre text, p_apellido text, p_telefono text
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v public.invitaciones_cuenta_erp;
  v_nombre text := regexp_replace(btrim(coalesce(p_nombre, '') || ' ' || coalesce(p_apellido, '')), '\s+', ' ', 'g');
begin
  -- El bloqueo de la fila impide que dos personas usen el mismo enlace a la vez.
  select * into v from public.invitaciones_cuenta_erp where huella = p_huella for update;
  if not found or v.usada is not null or v.revocada is not null or v.vence <= now() then
    raise exception 'El enlace ya se usó, venció o fue anulado. Pide uno nuevo' using errcode = '22023';
  end if;
  if v.correo is not null and v.correo is distinct from lower(btrim(p_correo)) then
    raise exception 'Este enlace es para otro correo' using errcode = '22023';
  end if;
  if length(btrim(coalesce(p_nombre, ''))) < 2 or length(btrim(coalesce(p_apellido, ''))) < 2 or length(v_nombre) > 120 then
    raise exception 'Escribe tu nombre y tu apellido' using errcode = '22023';
  end if;
  if coalesce(p_telefono, '') !~ '^[0-9+][0-9 -]{5,19}$' then
    raise exception 'Revisa el teléfono' using errcode = '22023';
  end if;
  insert into public.perfiles (id, nombre, rol, sede_id, max_descuento, telefono, exige_2fa, debe_cambiar_password)
  values (p_usuario, v_nombre, v.rol, v.sede_id, v.max_descuento, p_telefono, v.exige_2fa, false);
  update public.invitaciones_cuenta_erp set usada = now(), usada_por = p_usuario where id = v.id;
  return true;
end $$;

-- ---------------------------------------------------------------- Administración de cuentas
-- Correo, último ingreso y verificación viven en Supabase Auth: solo los ve el principal.
create function public.cuentas_sistema_erp() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not privado.es_raiz_sistema() then
    raise exception 'Solo el administrador principal administra accesos' using errcode = '42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', p.id, 'nombre', p.nombre, 'rol', p.rol, 'sede_id', p.sede_id, 'activo', p.activo,
      'max_descuento', p.max_descuento, 'telefono', p.telefono, 'es_raiz', p.es_raiz,
      'exige_2fa', p.exige_2fa or p.rol = 'admin', 'debe_cambiar_password', p.debe_cambiar_password,
      'correo', to_jsonb(u)->>'email', 'ultimo_ingreso', to_jsonb(u)->>'last_sign_in_at',
      'tiene_2fa', exists (select 1 from auth.mfa_factors f where f.user_id = p.id and f.status = 'verified')
    ) order by p.es_raiz desc, p.activo desc, p.nombre)
    from public.perfiles p join auth.users u on u.id = p.id), '[]'::jsonb);
end $$;

create or replace function public.registrar_accion_cuenta_erp(p_usuario uuid, p_accion text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_nombre text;
begin
  if not privado.es_raiz_sistema() then
    raise exception 'Solo el administrador principal administra accesos' using errcode = '42501';
  end if;
  if p_accion is null or p_accion not in ('contrasena_temporal', 'doble_factor_quitado') then
    raise exception 'Acción de cuenta inválida' using errcode = '22023';
  end if;
  if p_usuario is null or p_usuario = auth.uid() then
    raise exception 'Tu propia cuenta se administra desde Mi cuenta' using errcode = '22023';
  end if;
  select p.nombre into v_nombre from public.perfiles p where p.id = p_usuario for update;
  if not found then
    raise exception 'Usuario no encontrado' using errcode = '22023';
  end if;
  if p_accion = 'contrasena_temporal' then
    update public.perfiles set debe_cambiar_password = true where id = p_usuario;
  end if;
  insert into public.auditoria (actor_id, tabla, registro_id, operacion, antes, despues)
  values (auth.uid(), 'perfiles', p_usuario, 'CUENTA', null, jsonb_build_object(
    'accion', p_accion,
    'descripcion', case p_accion
      when 'contrasena_temporal' then 'Contraseña temporal para ' || v_nombre
      else 'Verificación en dos pasos quitada a ' || v_nombre end));
end $$;

revoke all on function privado.asignar_raiz(), privado.proteger_raiz(), privado.auditar_invitacion(),
  privado.es_raiz_sistema(),
  public.crear_invitacion_cuenta_erp(text, text, uuid, numeric, boolean, text, text, integer),
  public.revocar_invitacion_cuenta_erp(uuid), public.cuentas_sistema_erp(),
  public.consultar_invitacion_cuenta_servicio(text),
  public.usar_invitacion_cuenta_servicio(text, uuid, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function privado.es_raiz_sistema(),
  public.crear_invitacion_cuenta_erp(text, text, uuid, numeric, boolean, text, text, integer),
  public.revocar_invitacion_cuenta_erp(uuid), public.cuentas_sistema_erp() to authenticated;
grant execute on function public.consultar_invitacion_cuenta_servicio(text),
  public.usar_invitacion_cuenta_servicio(text, uuid, text, text, text, text) to service_role;
