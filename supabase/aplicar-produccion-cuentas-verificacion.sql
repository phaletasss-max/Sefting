-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261207103900_cuentas_y_verificacion.sql … 20261207103900_cuentas_y_verificacion.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.definir_condicion_pago_venta(uuid, text, date)') is not null) then
    raise exception 'Falta una migración anterior (20261207103800_condicion_pago_venta). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.registrar_accion_cuenta_erp(uuid, text)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207103900_cuentas_y_verificacion.sql
-- ---------------------------------------------------------------------

-- PT-11.5: cuentas del personal sin depender del correo, y verificación en dos pasos para quien la activa.
--
-- El correo de Supabase sin SMTP propio solo llega a los miembros del equipo del proyecto, así
-- que la invitación por correo no sirve para cualquier trabajador. El administrador:
--   · crea la cuenta con una contraseña temporal que entrega en persona;
--   · restablece con una contraseña temporal la de quien la olvidó;
--   · quita la verificación en dos pasos de quien perdió su celular.
-- Las operaciones de Supabase Auth las hace el servidor con la clave de servicio, después de
-- comprobar que quien lo pide es administrador con verificación en dos pasos. Esta función
-- exige el cambio de contraseña al entrar y deja la acción en la auditoría. Nadie la usa sobre
-- su propia cuenta: la propia se administra en «Mi cuenta».

create function public.registrar_accion_cuenta_erp(p_usuario uuid, p_accion text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_nombre text;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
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

revoke all on function public.registrar_accion_cuenta_erp(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.registrar_accion_cuenta_erp(uuid, text) to authenticated;

-- ---------------------------------------------------------------- Verificación en dos pasos
-- Antes solo el administrador necesitaba el código (aal2). Ahora también quien activó la
-- verificación en su cuenta: si no, alguien con su contraseña entraría sin el código.
-- Mismo patrón que la guía de Supabase («enforce MFA for users who have enrolled»).
-- Sin factores verificados, el resultado es el mismo que antes.
create or replace function privado.rol_sistema() returns text
language sql stable security definer set search_path = '' as $$
  select p.rol from public.perfiles p
  where p.id = auth.uid() and p.activo and not p.debe_cambiar_password
    and (
      coalesce(auth.jwt()->>'aal', '') = 'aal2'
      or (p.rol <> 'admin' and not exists (
        select 1 from auth.mfa_factors f where f.user_id = p.id and f.status = 'verified'))
    )
$$;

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
      ('20261207103900','cuentas_y_verificacion');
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
