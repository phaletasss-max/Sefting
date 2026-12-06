-- PT-12.3 · Intentos denegados en auditoría.
--
-- Cuando una función conectada a la matriz (PT-12.1) niega una acción, el error 42501
-- deshace toda la transacción: un insert en public.auditoria hecho ahí mismo también se
-- perdería. Postgres no tiene transacciones autónomas; la única forma de escribir desde la
-- transacción que falla es abrir otra conexión (dblink o pg_background), y eso exige guardar
-- en la base una cadena de conexión con credenciales: se descartó por seguridad (y PGlite,
-- donde corren las pruebas, no tiene esas extensiones).
--
-- Se registra en dos lugares:
--   1. privado.exigir_permiso escribe `raise log` (log de Postgres en Supabase), que no se
--      deshace con el rollback. Sirve de rastro aunque el cliente no colabore.
--   2. La app, al recibir 42501 con hint `permiso:<acción>`, llama en una transacción nueva a
--      public.registrar_acceso_denegado(acción), que deja la fila en auditoria
--      (tabla 'acciones_sistema', operación 'DENEGADO'). El usuario sigue viendo el mismo
--      «Acceso denegado».
-- La función solo registra lo que es verdad: el usuario autenticado no tiene ese permiso. Si lo
-- tiene, no escribe nada. Un mismo intento repetido queda una vez por minuto.

create index auditoria_denegados_idx on public.auditoria (actor_id, registro_id, fecha desc)
  where operacion = 'DENEGADO';

create function public.registrar_acceso_denegado(p_accion text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_accion public.acciones_sistema;
  v_rol text;
begin
  if auth.uid() is null then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select p.rol into v_rol from public.perfiles p where p.id = auth.uid();
  if not found then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_accion from public.acciones_sistema where codigo = p_accion;
  if not found then
    raise exception 'La acción indicada no existe' using errcode = '22023';
  end if;
  if not v_accion.conectada or privado.puede(p_accion) then
    return false;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('acceso-denegado:' || auth.uid()::text || ':' || p_accion, 0));
  if exists (
    select 1 from public.auditoria a
    where a.operacion = 'DENEGADO' and a.actor_id = auth.uid() and a.registro_id = v_accion.id
      and a.fecha > now() - interval '1 minute'
  ) then
    return false;
  end if;
  insert into public.auditoria (actor_id, tabla, registro_id, operacion, antes, despues)
  values (auth.uid(), 'acciones_sistema', v_accion.id, 'DENEGADO', null,
    jsonb_build_object('accion', v_accion.codigo, 'descripcion', v_accion.descripcion,
      'rol', v_rol, 'rol_activo', privado.rol_sistema()));
  return true;
end $$;

revoke all on function public.registrar_acceso_denegado(text) from public, anon, service_role;
grant execute on function public.registrar_acceso_denegado(text) to authenticated;
