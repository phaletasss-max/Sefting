-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (2 archivos)
-- 20261220100000_cuentas_por_invitacion.sql … 20261220110000_facturar_y_buscar.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.registrar_emision_manual_erp(uuid,text,integer,date)') is not null) then
    raise exception 'Falta una migración anterior (20261219100000_emision_manual_sunat). Aplica primero las migraciones previas.';
  end if;
  if to_regclass('public.invitaciones_cuenta_erp') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261220100000_cuentas_por_invitacion.sql
-- ---------------------------------------------------------------------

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

-- ---------------------------------------------------------------------
-- 20261220110000_facturar_y_buscar.sql
-- ---------------------------------------------------------------------

-- PT-14.6 · «Pasar a facturar», numeración uniforme y búsquedas.
--   · Una venta nace como nota de venta interna (NV01-000001) y solo está en General. Entra en
--     Declaración cuando se pasa a facturar y el comprobante queda emitido.
--   · deshacer_registro_manual_erp: para un comprobante que se registró por error sin haberlo
--     emitido en SUNAT. La venta vuelve a General y el registro borrado queda en la auditoría.
--   · numeracion_manual_erp: series para elegir con el número que sigue en cada una.
--   · Las ventas, cotizaciones y clientes se buscan por número, nombre, documento, placa o
--     teléfono, sin importar tildes ni mayúsculas.

create function privado.codigo_venta(p_numero bigint) returns text
language sql immutable set search_path = '' as $$
  select 'NV01-' || lpad(p_numero::text, greatest(6, length(p_numero::text)), '0')
$$;
-- Aparte de privado.texto_busqueda (mantenimiento), que conserva la ñ en claves ya guardadas.
create function privado.texto_listado(p text) returns text
language sql immutable set search_path = '' as $$
  select lower(translate(coalesce(p, ''), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun'))
$$;

-- El kardex, los bancos, la caja y los estados de cuenta decían «NV-1»; el PDF, «NV01-000001».
-- Se cambia solo esa etiqueta en la definición vigente de cada función y vista.
do $$
declare
  r record;
  v_nueva text;
begin
  for r in select p.oid, pg_get_functiondef(p.oid) as definicion
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'privado') and p.prokind = 'f' and p.prosrc like '%NV-%'
  loop
    v_nueva := regexp_replace(r.definicion,
      'NV-''\s*\|\|\s*(min\([a-z_.]+\)|[a-z_]+(?:\.[a-z_]+)?)', ''' || privado.codigo_venta(\1)', 'g');
    v_nueva := regexp_replace(v_nueva,
      'en la venta NV-%''(,\s+v_referencia, case p_medio when ''yape'' then ''Yape'' else ''Plin'' end, )v_numero',
      'en la venta %''\1privado.codigo_venta(v_numero)', 'g');
    if v_nueva like '%NV-%' then
      raise exception 'Queda un número de venta sin convertir en %', r.oid::regprocedure;
    end if;
    execute v_nueva;
  end loop;
  for r in select c.relname, array_to_string(c.reloptions, ', ') as opciones,
      pg_get_viewdef(c.oid) as definicion
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'v' and pg_get_viewdef(c.oid) like '%NV-%'
  loop
    v_nueva := regexp_replace(r.definicion,
      'NV-''::text \|\| ([a-z_]+\.[a-z_]+)', '''::text || privado.codigo_venta(\1)', 'g');
    if v_nueva like '%NV-%' then
      raise exception 'Queda un número de venta sin convertir en %', r.relname;
    end if;
    execute format('create or replace view public.%I with (%s) as %s', r.relname,
      coalesce(r.opciones, 'security_invoker=true'), v_nueva);
  end loop;
end $$;

-- ---------------------------------------------------------------- Deshacer un registro por error
create function public.deshacer_registro_manual_erp(p_venta uuid, p_motivo text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_cpe public.cpe_ventas_erp;
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 200 then
    raise exception 'Escribe el motivo (3 a 200 caracteres)' using errcode = '22023';
  end if;
  perform 1 from public.ventas_taller where id = p_venta for update;
  select * into v_cpe from public.cpe_ventas_erp where venta_id = p_venta for update;
  if v_cpe.id is null or v_cpe.proveedor is distinct from 'manual' then
    raise exception 'Solo se deshace un comprobante registrado a mano' using errcode = '22023';
  end if;
  if exists (select 1 from public.notas_credito_erp n where n.venta_id = p_venta) then
    raise exception 'El comprobante ya tiene una nota de crédito: no se deshace' using errcode = '22023';
  end if;
  begin
    delete from public.cpe_ventas_erp where id = v_cpe.id;
  exception when foreign_key_violation then
    raise exception 'El comprobante ya se envió al cliente: anúlalo con una nota de crédito' using errcode = '22023';
  end;
  insert into public.auditoria (actor_id, tabla, registro_id, operacion, antes, despues)
  values (auth.uid(), 'cpe_ventas_erp', v_cpe.id, 'DELETE', to_jsonb(v_cpe),
    jsonb_build_object('motivo', 'No se emitió en SUNAT: ' || v_motivo));
  -- El número vuelve a quedar libre si era el último de la serie.
  update public.series_cpe_erp set siguiente = v_cpe.numero
  where ambiente = v_cpe.ambiente and serie = v_cpe.serie and siguiente = v_cpe.numero + 1;
  update public.emisiones_manuales_erp set estado = 'cancelada',
    motivo_cancelacion = left('No se emitió en SUNAT: ' || v_motivo, 240), actualizada = now()
  where venta_id = p_venta and estado = 'registrada';
  return true;
end $$;

-- Series para elegir en modo manual y el número que sigue. SUNAT tiene la última palabra: en su
-- portal numera solo (E001 y EB01); F y B son de un sistema propio o de un proveedor.
create function public.numeracion_manual_erp(p_tipo text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_portal text := case p_tipo when 'factura' then 'E001' when 'boleta' then 'EB01' end;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if v_portal is null then
    raise exception 'Elige boleta o factura' using errcode = '22023';
  end if;
  return (
    with series as (
      select v_portal as serie
      union select coalesce(case p_tipo when 'factura' then p.serie_factura else p.serie_boleta end,
        case p_tipo when 'factura' then 'F001' else 'B001' end) from public.parametros_erp p
      union select c.serie from public.cpe_ventas_erp c
        where c.ambiente = 'produccion' and c.tipo = p_tipo
    )
    select jsonb_agg(jsonb_build_object('serie', s.serie, 'siguiente', greatest(
        coalesce((select max(c.numero) + 1 from public.cpe_ventas_erp c
          where c.ambiente = 'produccion' and c.serie = s.serie), 1),
        -- Las notas de crédito del portal comparten serie con las facturas, pero no su numeración.
        case when s.serie ~ '^(F|B)' then coalesce((select x.siguiente from public.series_cpe_erp x
          where x.ambiente = 'produccion' and x.serie = s.serie), 1) else 1 end))
      order by s.serie <> v_portal, s.serie)
    from series s);
end $$;

-- ---------------------------------------------------------------- Situación y búsqueda
create function privado.situacion_venta_erp(p_venta uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return coalesce((select case
      when exists (select 1 from public.notas_credito_erp n where n.venta_id = v.id
        and n.ambiente = 'produccion' and n.estado = 'aceptado') then 'anulado'
      when c.estado = 'aceptado' and c.ambiente = 'produccion' then 'emitido'
      when c.estado in ('preparado', 'enviando', 'pendiente', 'incierto') and c.ambiente = 'produccion' then 'en_tramite'
      when exists (select 1 from public.emisiones_manuales_erp e where e.venta_id = v.id and e.estado = 'pendiente')
        then 'por_emitir'
      else 'interno' end
    from public.ventas_taller v left join public.cpe_ventas_erp c on c.venta_id = v.id
    where v.id = p_venta), 'interno');
end $$;

create or replace view public.ventas_demo_ruc_erp
with (security_barrier = true, security_invoker = true) as
select v.id, v.numero, v.cliente, v.documento, v.placa, v.visita_id, v.registrada,
  v.subtotal, v.igv, v.total,
  case when v.anulada is null
    then v.total - c.cobrado - coalesce(a.total_ajuste - a.reembolso, 0::numeric)
    else 0::numeric
  end as saldo,
  v.anulada,
  privado.venta_fiscal_erp(v.id) as fiscal,
  coalesce(a.total_ajuste, 0::numeric) as ajuste_parcial,
  v.total - coalesce(a.total_ajuste, 0::numeric) as total_neto,
  privado.situacion_venta_erp(v.id) as situacion,
  privado.texto_listado(concat_ws(' ', privado.codigo_venta(v.numero), v.cliente, v.documento, v.placa)) as busqueda
from public.ventas_taller v
left join public.acumulado_devolucion_erp a on a.venta_id = v.id
cross join lateral (
  select coalesce(sum(k.importe), 0::numeric) as cobrado
  from public.ventas_taller_cobros k where k.venta_id = v.id
) c
where (select privado.rol_sistema()) = any (array['admin','vendedor','caja']::text[]);

create or replace view public.resumen_cotizaciones_erp with (security_invoker = true) as
select q.id, q.codigo, q.version, q.origen, q.visita_id, q.creada, q.vence, q.estado,
  q.condiciones, q.garantia, q.subtotal, q.igv, q.total, q.presupuesto_global, q.motivo_rechazo,
  coalesce(c.nombre, q.cliente_libre) as cliente, v.placa, detalle.descripcion, detalle.lineas,
  q.revision, q.reemplazada_por, q.enviada_en, q.aprobada_en, q.aprobada_nombre, q.aprobada_medio,
  q.rechazada as rechazada_en, q.vendedor_id,
  (q.estado = 'enviada' and not q.presupuesto_global and q.reemplazada_por is null
    and q.vence between (now() at time zone 'America/Lima')::date and (now() at time zone 'America/Lima')::date + 3)
    as por_vencer,
  q.venta_id,
  privado.texto_listado(concat_ws(' ', q.codigo, coalesce(c.nombre, q.cliente_libre), c.documento, c.telefono,
    v.placa, detalle.descripcion)) as busqueda
from public.cotizaciones_erp q
left join public.clientes c on c.id = q.cliente_id
left join public.vehiculos v on v.id = q.vehiculo_id
cross join lateral (
  select string_agg(l.descripcion, E'\n' order by l.orden) as descripcion,
    coalesce(jsonb_agg(to_jsonb(l) - 'retirada_en' order by l.orden), '[]'::jsonb) as lineas
  from public.cotizacion_lineas_erp l where l.cotizacion_id = q.id and l.retirada_en is null
) detalle;

create view public.clientes_busqueda_erp with (security_invoker = true) as
select c.id, c.nombre, c.documento, c.telefono, c.correo, c.activo, c.etiquetas, w.placas,
  privado.texto_listado(concat_ws(' ', c.nombre, c.documento, c.telefono, c.whatsapp, c.correo, w.placas)) as busqueda
from public.clientes c
left join lateral (
  select string_agg(v.placa, ' ' order by v.placa) as placas from public.vehiculos v where v.cliente_id = c.id
) w on true;
revoke all on public.clientes_busqueda_erp from public, anon, authenticated, service_role;
grant select on public.clientes_busqueda_erp to authenticated;

-- ---------------------------------------------------------------- Cliente sin vehículo
create function public.crear_cliente_erp(
  p_nombre text, p_documento text, p_telefono text, p_whatsapp text, p_correo text, p_direccion text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_nombre text := regexp_replace(btrim(coalesce(p_nombre, '')), '\s+', ' ', 'g');
  v_documento text := nullif(btrim(coalesce(p_documento, '')), '');
  v_id uuid;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_nombre) not between 2 and 120 then
    raise exception 'Escribe el nombre o la razón social (2 a 120 caracteres)' using errcode = '22023';
  end if;
  -- Dos altas simultáneas del mismo documento no deben duplicar al cliente.
  perform pg_advisory_xact_lock(hashtext('crear_cliente_erp'));
  insert into public.clientes (nombre) values (v_nombre) returning id into v_id;
  -- Reutiliza las validaciones de la ficha: documento repetido, WhatsApp, correo y dirección.
  perform public.actualizar_cliente(v_id, v_nombre, v_documento, p_telefono, true);
  perform public.actualizar_contacto_cliente(v_id, p_whatsapp, p_correo, p_direccion, null, '{}'::text[]);
  return v_id;
end $$;

-- El DNI es obligatorio en boletas de más de S/ 700 también por proveedor.
create function privado.exigir_dni_boleta() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.tipo = 'boleta' and new.documento = '00000000'
    and (select v.total from public.ventas_taller v where v.id = new.venta_id) > 700 then
    raise exception 'Una boleta de más de S/ 700 necesita el DNI del cliente' using errcode = '22023';
  end if;
  return new;
end $$;
create trigger exigir_dni_boleta before insert on public.cpe_ventas_erp
  for each row execute function privado.exigir_dni_boleta();

revoke all on function privado.codigo_venta(bigint), privado.texto_listado(text),
  privado.situacion_venta_erp(uuid), privado.exigir_dni_boleta(),
  public.deshacer_registro_manual_erp(uuid, text), public.numeracion_manual_erp(text),
  public.crear_cliente_erp(text, text, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function privado.codigo_venta(bigint), privado.texto_listado(text),
  privado.situacion_venta_erp(uuid),
  public.deshacer_registro_manual_erp(uuid, text), public.numeracion_manual_erp(text),
  public.crear_cliente_erp(text, text, text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- Registro en el historial de migraciones de Supabase (si existe)
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then
    return;
  end if;
  create temp table _migraciones_sefting (v text, n text) on commit drop;
  insert into _migraciones_sefting values
      ('20261220100000','cuentas_por_invitacion'),
      ('20261220110000','facturar_y_buscar');
  if exists (select 1 from information_schema.columns
             where table_schema = 'supabase_migrations'
               and table_name = 'schema_migrations' and column_name = 'name') then
    execute 'insert into supabase_migrations.schema_migrations (version, name)
             select v, n from _migraciones_sefting m
             where not exists (select 1 from supabase_migrations.schema_migrations s where s.version = m.v)';
  else
    execute 'insert into supabase_migrations.schema_migrations (version)
             select v from _migraciones_sefting m
             where not exists (select 1 from supabase_migrations.schema_migrations s where s.version = m.v)';
  end if;
end $$;

commit;
