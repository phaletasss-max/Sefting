-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261210102500_trazabilidad_mensajes.sql … 20261210102500_trazabilidad_mensajes.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'exportar_existencias_erp' and 'disponible' = any(p.proargnames))) then
    raise exception 'Falta una migración anterior (20261208210300_exportar_existencias_disponible). Aplica primero las migraciones previas.';
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'mensajes_cliente' and column_name = 'estado_envio') then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261210102500_trazabilidad_mensajes.sql
-- ---------------------------------------------------------------------

-- PT-26.2 / PT-17.2: abrir wa.me no demuestra envío ni entrega.
-- Los registros históricos tampoco tienen confirmación de un proveedor.
-- No se reescribe la línea de tiempo ni se almacena el mensaje o el token.
-- Hasta integrar un proveedor, los RPC manuales solo admiten WhatsApp.

alter table public.mensajes_cliente
  add column estado_envio text not null default 'no_confirmado'
    check (estado_envio in ('no_confirmado', 'enviado', 'entregado', 'fallido'));

comment on column public.mensajes_cliente.estado_envio is
  'Sin confirmación de transporte: no_confirmado. Enviado y entregado requieren evidencia del proveedor.';

create or replace function public.registrar_mensaje_orden_erp(p_orden uuid, p_plantilla text, p_canal text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.ordenes_trabajo;
  v_nombre text;
begin
  if auth.uid() is null or coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_canal is distinct from 'whatsapp' then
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
  perform privado.registrar_evento_ot(o.id, 'nota', 'Mensaje «' || v_nombre || '» — intento de apertura de WhatsApp (envío no confirmado)');
end $$;
revoke all on function public.registrar_mensaje_orden_erp(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.registrar_mensaje_orden_erp(uuid, text, text) to authenticated;

create or replace function public.registrar_aviso_mantenimiento_erp(p_mantenimiento uuid, p_canal text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  m public.mantenimientos;
  v_cliente uuid;
begin
  if auth.uid() is null or coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_canal is distinct from 'whatsapp' then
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
      ('20261210102500','trazabilidad_mensajes');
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
