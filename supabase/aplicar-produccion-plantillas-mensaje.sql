-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261207103000_plantillas_mensaje.sql … 20261207103000_plantillas_mensaje.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regclass('privado.enlaces_cliente') is not null) then
    raise exception 'Falta una migración anterior (20261207102900_enlaces_aprobacion_cliente). Aplica primero las migraciones previas.';
  end if;
  if to_regclass('public.plantillas_mensaje') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207103000_plantillas_mensaje.sql
-- ---------------------------------------------------------------------

-- PT-26.1 · Plantillas de mensaje para el cliente (WhatsApp y correo).
--   · Cinco plantillas fijas por clave: vehículo recibido, cotización lista, avance, listo para
--     recoger y recordatorio de mantenimiento. El taller edita el texto; no se crean ni borran.
--   · Variables admitidas: {cliente}, {placa}, {enlace}, {total}. La base rechaza cualquier otra
--     llave entre corchetes para que un error de tipeo no llegue al cliente.
--   · Leen admin, vendedor y caja (quienes envían). Solo admin edita. Cada cambio queda en auditoría.

create table public.plantillas_mensaje (
  id uuid primary key default gen_random_uuid(),
  clave text not null unique check (clave in ('vehiculo_recibido', 'cotizacion_lista', 'avance',
    'listo_recoger', 'recordatorio_mantenimiento')),
  nombre text not null check (length(nombre) between 3 and 60),
  orden smallint not null unique,
  cuerpo text not null check (length(btrim(cuerpo)) between 10 and 1000),
  actualizada timestamptz not null default now(),
  actualizada_por uuid references public.perfiles(id)
);

alter table public.plantillas_mensaje enable row level security;
revoke all on public.plantillas_mensaje from public, anon, authenticated, service_role;
grant select on public.plantillas_mensaje to authenticated;
create policy plantillas_mensaje_lectura on public.plantillas_mensaje for select to authenticated
  using ((select privado.rol_sistema()) in ('admin', 'vendedor', 'caja'));
create trigger auditoria_plantillas_mensaje after insert or update or delete on public.plantillas_mensaje
  for each row execute function privado.registrar_auditoria();

insert into public.plantillas_mensaje (clave, nombre, orden, cuerpo) values
  ('vehiculo_recibido', 'Vehículo recibido', 1,
   'Hola {cliente}, recibimos su vehículo de placa {placa} en Sefting. Puede seguir el avance aquí: {enlace}'),
  ('cotizacion_lista', 'Cotización lista', 2,
   'Hola {cliente}, la cotización para su vehículo {placa} está lista por un total de {total}. Revísela aquí: {enlace}'),
  ('avance', 'Avance del trabajo', 3,
   'Hola {cliente}, le informamos el avance del trabajo en su vehículo {placa}. Detalle: {enlace}'),
  ('listo_recoger', 'Listo para recoger', 4,
   'Hola {cliente}, su vehículo {placa} está listo para recoger. Total: {total}. Le esperamos en Sefting. {enlace}'),
  ('recordatorio_mantenimiento', 'Recordatorio de mantenimiento', 5,
   'Hola {cliente}, le recordamos que su vehículo {placa} tiene un mantenimiento programado. Escríbanos para reservar su cita.');

create function public.guardar_plantilla_mensaje(p_clave text, p_cuerpo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_cuerpo text := btrim(coalesce(p_cuerpo, ''));
  v_llave text;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_cuerpo) not between 10 and 1000 then
    raise exception 'El mensaje debe tener de 10 a 1000 caracteres' using errcode = '22023';
  end if;
  for v_llave in select m[1] from regexp_matches(v_cuerpo, '\{([^{}]*)\}', 'g') m loop
    if v_llave not in ('cliente', 'placa', 'enlace', 'total') then
      raise exception 'La variable {%} no existe. Usa {cliente}, {placa}, {enlace} o {total}', v_llave
        using errcode = '22023';
    end if;
  end loop;
  update public.plantillas_mensaje set cuerpo = v_cuerpo, actualizada = now(), actualizada_por = auth.uid()
  where clave = p_clave;
  if not found then
    raise exception 'Plantilla no encontrada' using errcode = '22023';
  end if;
end $$;
revoke all on function public.guardar_plantilla_mensaje(text, text) from public, anon, authenticated, service_role;
grant execute on function public.guardar_plantilla_mensaje(text, text) to authenticated;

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
      ('20261207103000','plantillas_mensaje');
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
