-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (2 archivos)
-- 20261207103300_mensajes_cliente.sql … 20261207103400_recordatorios_mantenimiento.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.revocar_enlace_portal_erp(uuid)') is not null) then
    raise exception 'Falta una migración anterior (20261207103200_portal_vencimiento_revocacion). Aplica primero las migraciones previas.';
  end if;
  if to_regclass('public.mensajes_cliente') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207103300_mensajes_cliente.sql
-- ---------------------------------------------------------------------

-- PT-26.2 · Registro de mensajes enviados al cliente.
--   · El panel arma el mensaje con la plantilla (PT-26.1) y abre WhatsApp con un enlace wa.me;
--     la base solo registra qué plantilla se envió, por qué canal, a qué cliente y quién lo hizo.
--   · No se guarda el texto: puede llevar el enlace del portal, que es una credencial.
--   · El envío desde una orden queda además en su línea de tiempo (PT-21.4).
--   · mensajes_cliente no se edita ni se borra (solo insert por función).

create table public.mensajes_cliente (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes(id),
  orden_id uuid references public.ordenes_trabajo(id),
  mantenimiento_id uuid references public.mantenimientos(id),
  plantilla text not null references public.plantillas_mensaje(clave),
  canal text not null check (canal in ('whatsapp', 'correo')),
  registrado timestamptz not null default now(),
  registrado_por uuid not null references public.perfiles(id)
);
create index mensajes_cliente_orden on public.mensajes_cliente (orden_id, registrado) where orden_id is not null;
create index mensajes_cliente_mantenimiento on public.mensajes_cliente (mantenimiento_id, registrado)
  where mantenimiento_id is not null;

alter table public.mensajes_cliente enable row level security;
revoke all on public.mensajes_cliente from public, anon, authenticated, service_role;
grant select on public.mensajes_cliente to authenticated;
create policy mensajes_cliente_lectura on public.mensajes_cliente for select to authenticated
  using ((select privado.rol_sistema()) in ('admin', 'vendedor', 'caja'));
create trigger auditoria_mensajes_cliente after insert or update or delete on public.mensajes_cliente
  for each row execute function privado.registrar_auditoria();

create function public.registrar_mensaje_orden_erp(p_orden uuid, p_plantilla text, p_canal text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.ordenes_trabajo;
  v_nombre text;
begin
  if auth.uid() is null or coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_canal is null or p_canal not in ('whatsapp', 'correo') then
    raise exception 'Canal inválido' using errcode = '22023';
  end if;
  select nombre into v_nombre from public.plantillas_mensaje where clave = p_plantilla;
  if not found then
    raise exception 'Plantilla no encontrada' using errcode = '22023';
  end if;
  select * into o from public.ordenes_trabajo where id = p_orden;
  if not found then
    raise exception 'Orden de trabajo no encontrada' using errcode = '22023';
  end if;
  insert into public.mensajes_cliente (cliente_id, orden_id, plantilla, canal, registrado_por)
  values (o.cliente_id, o.id, p_plantilla, p_canal, auth.uid());
  perform privado.registrar_evento_ot(o.id, 'nota', 'Mensaje «' || v_nombre || '» enviado por ' ||
    case p_canal when 'whatsapp' then 'WhatsApp' else 'correo' end);
end $$;
revoke all on function public.registrar_mensaje_orden_erp(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.registrar_mensaje_orden_erp(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- 20261207103400_recordatorios_mantenimiento.sql
-- ---------------------------------------------------------------------

-- PT-17.2 · Aviso al cliente de su próximo mantenimiento.
--   · mantenimientos_por_avisar_erp: lista del día con los mantenimientos programados cuya fecha
--     llega dentro del plazo (o cuyo kilometraje ya se alcanzó), con el mismo criterio que
--     alertas_vehiculos (PT-27.5). Trae el propietario vigente, su WhatsApp y el último aviso.
--   · registrar_aviso_mantenimiento_erp: deja constancia del recordatorio enviado con la
--     plantilla «recordatorio_mantenimiento» (PT-26.1) en mensajes_cliente (PT-26.2).
--   · Admin y ventas avisan; caja no.

create function public.mantenimientos_por_avisar_erp(p_dias integer)
returns table (
  mantenimiento_id uuid, vehiculo_id uuid, placa text, cliente text, whatsapp text, detalle text,
  proxima_fecha date, proximo_km integer, kilometraje integer, dias integer, ultimo_aviso timestamptz
) language plpgsql stable security definer set search_path = '' as $$
declare v_hoy date := (now() at time zone 'America/Lima')::date;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_dias is null or p_dias not between 0 and 60 then
    raise exception 'El plazo debe estar entre 0 y 60 días' using errcode = '22023';
  end if;
  return query
  select m.id, v.id, v.placa, c.nombre, c.whatsapp, m.descripcion, m.proxima_fecha, m.proximo_km,
    v.kilometraje, (m.proxima_fecha - v_hoy)::integer,
    (select max(x.registrado) from public.mensajes_cliente x where x.mantenimiento_id = m.id)
  from public.mantenimientos m
  join public.vehiculos v on v.id = m.vehiculo_id
  join public.clientes c on c.id = v.cliente_id
  where m.estado = 'programado'
    and (m.proxima_fecha <= v_hoy + p_dias or m.proximo_km <= v.kilometraje)
  order by m.proxima_fecha nulls first, v.placa
  limit 300;
end $$;
revoke all on function public.mantenimientos_por_avisar_erp(integer) from public, anon, authenticated, service_role;
grant execute on function public.mantenimientos_por_avisar_erp(integer) to authenticated;

create function public.registrar_aviso_mantenimiento_erp(p_mantenimiento uuid, p_canal text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  m public.mantenimientos;
  v_cliente uuid;
begin
  if auth.uid() is null or coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_canal is null or p_canal not in ('whatsapp', 'correo') then
    raise exception 'Canal inválido' using errcode = '22023';
  end if;
  select * into m from public.mantenimientos where id = p_mantenimiento;
  if not found then
    raise exception 'Mantenimiento no encontrado' using errcode = '22023';
  end if;
  if m.estado <> 'programado' then
    raise exception 'Solo se avisa un mantenimiento programado' using errcode = '22023';
  end if;
  select cliente_id into v_cliente from public.vehiculos where id = m.vehiculo_id;
  insert into public.mensajes_cliente (cliente_id, mantenimiento_id, plantilla, canal, registrado_por)
  values (v_cliente, m.id, 'recordatorio_mantenimiento', p_canal, auth.uid());
end $$;
revoke all on function public.registrar_aviso_mantenimiento_erp(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.registrar_aviso_mantenimiento_erp(uuid, text) to authenticated;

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
      ('20261207103300','mensajes_cliente'),
      ('20261207103400','recordatorios_mantenimiento');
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
