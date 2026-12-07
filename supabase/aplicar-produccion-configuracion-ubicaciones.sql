-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261207100500_configuracion_ubicaciones.sql … 20261207100500_configuracion_ubicaciones.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.registrar_lectura_conteo_erp(uuid,uuid,text,numeric,boolean)') is not null) then
    raise exception 'Falta una migración anterior (20261207100400_lecturas_conteo_idempotentes). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.guardar_sede_erp(uuid,text,boolean)') is not null or to_regprocedure('public.guardar_bahia_erp(uuid,text,integer,boolean,boolean)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207100500_configuracion_ubicaciones.sql
-- ---------------------------------------------------------------------

-- PT-11.2: administración de sedes y bahías; almacenes reutilizan PT-02.2.
-- No se eliminan ubicaciones ni se modifican identificadores históricos.

create function public.guardar_sede_erp(p_id uuid, p_nombre text, p_activo boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_nombre text := btrim(coalesce(p_nombre, ''));
  v_sede public.sedes;
begin
  if auth.uid() is null or privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or length(v_nombre) not between 2 and 80 or p_activo is null then
    raise exception 'Revisa el nombre y estado de la sede' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(202612071105);
  select * into v_sede from public.sedes where id = p_id for update;
  if exists (select 1 from public.sedes s
    where lower(btrim(s.nombre)) = lower(v_nombre) and s.id <> p_id) then
    raise exception 'Ya existe una sede con ese nombre' using errcode = '22023';
  end if;
  if not p_activo and (
    exists (select 1 from public.perfiles p where p.sede_id = p_id and p.activo)
    or exists (select 1 from public.almacenes a where a.sede_id = p_id and a.activo)
  ) then
    raise exception 'La sede tiene perfiles o almacenes activos' using errcode = '22023';
  end if;
  if v_sede.id is null then
    insert into public.sedes(id,nombre,activo) values(p_id,v_nombre,p_activo);
  else
    update public.sedes set nombre=v_nombre, activo=p_activo where id=p_id
      and (nombre,activo) is distinct from (v_nombre,p_activo);
  end if;
  return p_id;
end $$;

-- Serializa las nuevas asignaciones activas con la desactivación de la sede.
create function privado.validar_sede_activa_erp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.activo and new.sede_id is not null then
    if tg_op = 'UPDATE' then
      if new.sede_id is not distinct from old.sede_id and new.activo = old.activo then
        return new;
      end if;
    end if;
    perform 1 from public.sedes s where s.id=new.sede_id and s.activo for share;
    if not found then
      raise exception 'Elige una sede activa' using errcode = '22023';
    end if;
  end if;
  return new;
end $$;
create trigger validar_sede_perfil before insert or update of sede_id, activo on public.perfiles
  for each row execute function privado.validar_sede_activa_erp();
create trigger validar_sede_almacen before insert or update of sede_id, activo on public.almacenes
  for each row execute function privado.validar_sede_activa_erp();
revoke all on function privado.validar_sede_activa_erp() from public, anon, authenticated, service_role;

create function public.guardar_bahia_erp(
  p_id uuid, p_nombre text, p_orden integer, p_exclusiva boolean, p_activo boolean
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_nombre text := btrim(coalesce(p_nombre, ''));
  v_bahia public.bahias;
begin
  if auth.uid() is null or privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or length(v_nombre) not between 2 and 40
    or p_orden is null or p_orden not between 0 and 9999
    or p_exclusiva is null or p_activo is null then
    raise exception 'Revisa nombre, orden y estado de la bahía' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(202612071106);
  -- Mismo candado de fila que ubicar_ot; ninguna asignación entra al desactivar.
  select * into v_bahia from public.bahias where id=p_id for update;
  if exists (select 1 from public.bahias b
    where lower(btrim(b.nombre))=lower(v_nombre) and b.id<>p_id) then
    raise exception 'Ya existe una bahía con ese nombre' using errcode = '22023';
  end if;
  if v_bahia.id is not null and (
    not p_activo or p_exclusiva is distinct from v_bahia.exclusiva
  ) and exists (
    select 1 from public.ordenes_trabajo o join public.visitas v on v.id=o.visita_id
    where o.bahia_id=p_id and v.salida is null
  ) then
    raise exception 'Libera la bahía antes de desactivarla o cambiar su exclusividad' using errcode = '22023';
  end if;
  if v_bahia.id is null then
    insert into public.bahias(id,nombre,orden,exclusiva,activo)
    values(p_id,v_nombre,p_orden,p_exclusiva,p_activo);
  else
    update public.bahias set nombre=v_nombre, orden=p_orden, exclusiva=p_exclusiva, activo=p_activo
    where id=p_id and (nombre,orden,exclusiva,activo)
      is distinct from (v_nombre,p_orden,p_exclusiva,p_activo);
  end if;
  return p_id;
end $$;

revoke all on function public.guardar_sede_erp(uuid,text,boolean),
  public.guardar_bahia_erp(uuid,text,integer,boolean,boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.guardar_sede_erp(uuid,text,boolean),
  public.guardar_bahia_erp(uuid,text,integer,boolean,boolean) to authenticated;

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
      ('20261207100500','configuracion_ubicaciones');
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
