-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (2 archivos)
-- 20261207103100_portal_orden_cliente.sql … 20261207103200_portal_vencimiento_revocacion.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regclass('public.plantillas_mensaje') is not null) then
    raise exception 'Falta una migración anterior (20261207103000_plantillas_mensaje). Aplica primero las migraciones previas.';
  end if;
  if to_regclass('privado.enlaces_portal') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207103100_portal_orden_cliente.sql
-- ---------------------------------------------------------------------

-- PT-25.1 · Portal del cliente: estado de la orden por enlace opaco.
--   · Mismo modelo de seguridad que PT-24.2: el token (32 bytes aleatorios) solo existe en el
--     servidor y en el enlace; la base guarda su huella SHA-256. Un enlace activo por orden:
--     emitir otro revoca el anterior.
--   · ver_orden_publica solo la invoca el servidor de la landing con service_role y comparte el
--     límite de 20 intentos por minuto e IP de privado.permitir_intento_enlace.
--   · Devuelve solo esa orden: placa, vehículo, código, estado, fecha prometida, avance de tareas
--     y una línea de tiempo de estados y actas. Sin IDs internos, importes, notas internas,
--     detalle de los cambios ni nombres del personal.

create table privado.enlaces_portal (
  id uuid primary key default gen_random_uuid(),
  orden_id uuid not null references public.ordenes_trabajo(id),
  huella text not null unique check (huella ~ '^[0-9a-f]{64}$'),
  emitido_por uuid not null references public.perfiles(id),
  emitido timestamptz not null default clock_timestamp(),
  vence timestamptz not null,
  revocado timestamptz,
  revocado_por uuid references public.perfiles(id),
  check (vence > emitido),
  check (revocado is not null or revocado_por is null)
);
create unique index enlace_portal_activo on privado.enlaces_portal (orden_id) where revocado is null;
alter table privado.enlaces_portal enable row level security;
revoke all on privado.enlaces_portal from public, anon, authenticated, service_role;

create function public.emitir_enlace_portal_erp(p_orden uuid, p_huella text) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  o public.ordenes_trabajo;
  v_vence timestamptz := clock_timestamp() + interval '90 days';
begin
  if auth.uid() is null or coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_huella is null or p_huella !~ '^[0-9a-f]{64}$' then
    raise exception 'Enlace inválido' using errcode = '22023';
  end if;
  select * into o from public.ordenes_trabajo where id = p_orden for update;
  if not found then
    raise exception 'Orden de trabajo no encontrada' using errcode = '22023';
  end if;
  if o.estado = 'cancelado' then
    raise exception 'La orden % está cancelada: no se comparte', o.codigo using errcode = '22023';
  end if;
  update privado.enlaces_portal set revocado = clock_timestamp(), revocado_por = auth.uid()
  where orden_id = o.id and revocado is null;
  insert into privado.enlaces_portal (orden_id, huella, emitido_por, vence)
  values (o.id, p_huella, auth.uid(), v_vence);
  perform privado.registrar_evento_ot(o.id, 'nota', 'Enlace del portal del cliente emitido');
  return v_vence;
end $$;
revoke all on function public.emitir_enlace_portal_erp(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.emitir_enlace_portal_erp(uuid, text) to authenticated;

create function public.ver_orden_publica(p_huella text, p_ip inet) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not privado.permitir_intento_enlace(p_ip) then return null; end if;
  if p_huella is null or p_huella !~ '^[0-9a-f]{64}$' then return null; end if;
  return (
    select jsonb_build_object(
      'codigo', o.codigo,
      'placa', ve.placa,
      'vehiculo', btrim(ve.marca || ' ' || ve.modelo),
      'estado', o.estado,
      'estado_desde', o.estado_desde,
      'ingreso', vi.ingreso,
      'salida', vi.salida,
      'fecha_prometida', o.fecha_prometida,
      'tareas_total', (select count(*)::int from public.ot_tareas t where t.orden_id = o.id and t.estado <> 'anulada'),
      'tareas_terminadas', (select count(*)::int from public.ot_tareas t where t.orden_id = o.id and t.estado = 'terminada'),
      'linea', coalesce((
        select jsonb_agg(jsonb_build_object('fecha', ev.registrado, 'tipo', ev.tipo, 'estado', ev.estado_nuevo,
            'acta', case when ev.tipo = 'acta' then
              case when ev.detalle like 'Acta de ingreso%' then 'ingreso' else 'salida' end end)
          order by ev.registrado, ev.id)
        from public.ot_eventos ev
        where ev.orden_id = o.id and ev.tipo in ('apertura', 'estado', 'acta')
          and (ev.tipo <> 'estado' or ev.estado_nuevo is not null)
          and not (ev.historico and ev.tipo = 'estado')), '[]'::jsonb))
    from privado.enlaces_portal e
    join public.ordenes_trabajo o on o.id = e.orden_id
    join public.visitas vi on vi.id = o.visita_id
    join public.vehiculos ve on ve.id = o.vehiculo_id
    where e.huella = p_huella and e.revocado is null and e.vence > clock_timestamp()
      and o.estado <> 'cancelado'
  );
end $$;
revoke all on function public.ver_orden_publica(text, inet) from public, anon, authenticated, service_role;
grant execute on function public.ver_orden_publica(text, inet) to service_role;

-- ---------------------------------------------------------------------
-- 20261207103200_portal_vencimiento_revocacion.sql
-- ---------------------------------------------------------------------

-- PT-25.3 · Vencimiento y revocación del enlace del portal.
--   · El enlace deja de funcionar 30 días después de la entrega del vehículo (o a los 90 días de
--     emitido, lo que ocurra primero). La regla se evalúa en cada lectura: no hay tarea programada.
--   · El personal (admin y ventas) lo revoca desde la visita y deja de funcionar al instante;
--     también puede regenerarlo, lo que anula el anterior (PT-25.1).
--   · enlace_portal_erp informa al panel si hay un enlace activo y hasta cuándo, sin la huella.

create function privado.vence_enlace_portal(p_enlace privado.enlaces_portal, p_salida timestamptz)
returns timestamptz language sql immutable set search_path = '' as $$
  select least(p_enlace.vence, p_salida + interval '30 days')
$$;
revoke all on function privado.vence_enlace_portal(privado.enlaces_portal, timestamptz)
  from public, anon, authenticated, service_role;

create or replace function public.ver_orden_publica(p_huella text, p_ip inet) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not privado.permitir_intento_enlace(p_ip) then return null; end if;
  if p_huella is null or p_huella !~ '^[0-9a-f]{64}$' then return null; end if;
  return (
    select jsonb_build_object(
      'codigo', o.codigo,
      'placa', ve.placa,
      'vehiculo', btrim(ve.marca || ' ' || ve.modelo),
      'estado', o.estado,
      'estado_desde', o.estado_desde,
      'ingreso', vi.ingreso,
      'salida', vi.salida,
      'fecha_prometida', o.fecha_prometida,
      'tareas_total', (select count(*)::int from public.ot_tareas t where t.orden_id = o.id and t.estado <> 'anulada'),
      'tareas_terminadas', (select count(*)::int from public.ot_tareas t where t.orden_id = o.id and t.estado = 'terminada'),
      'linea', coalesce((
        select jsonb_agg(jsonb_build_object('fecha', ev.registrado, 'tipo', ev.tipo, 'estado', ev.estado_nuevo,
            'acta', case when ev.tipo = 'acta' then
              case when ev.detalle like 'Acta de ingreso%' then 'ingreso' else 'salida' end end)
          order by ev.registrado, ev.id)
        from public.ot_eventos ev
        where ev.orden_id = o.id and ev.tipo in ('apertura', 'estado', 'acta')
          and (ev.tipo <> 'estado' or ev.estado_nuevo is not null)
          and not (ev.historico and ev.tipo = 'estado')), '[]'::jsonb))
    from privado.enlaces_portal e
    join public.ordenes_trabajo o on o.id = e.orden_id
    join public.visitas vi on vi.id = o.visita_id
    join public.vehiculos ve on ve.id = o.vehiculo_id
    where e.huella = p_huella and e.revocado is null
      and privado.vence_enlace_portal(e, vi.salida) > clock_timestamp()
      and o.estado <> 'cancelado'
  );
end $$;
revoke all on function public.ver_orden_publica(text, inet) from public, anon, authenticated, service_role;
grant execute on function public.ver_orden_publica(text, inet) to service_role;

create function public.revocar_enlace_portal_erp(p_orden uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  perform 1 from public.ordenes_trabajo where id = p_orden for update;
  if not found then
    raise exception 'Orden de trabajo no encontrada' using errcode = '22023';
  end if;
  update privado.enlaces_portal set revocado = clock_timestamp(), revocado_por = auth.uid()
  where orden_id = p_orden and revocado is null;
  if found then
    perform privado.registrar_evento_ot(p_orden, 'nota', 'Enlace del portal del cliente revocado');
  end if;
end $$;
revoke all on function public.revocar_enlace_portal_erp(uuid) from public, anon, authenticated, service_role;
grant execute on function public.revocar_enlace_portal_erp(uuid) to authenticated;

create function public.enlace_portal_erp(p_orden uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object('emitido', e.emitido, 'vence', privado.vence_enlace_portal(e, vi.salida),
      'vigente', privado.vence_enlace_portal(e, vi.salida) > clock_timestamp())
    from privado.enlaces_portal e
    join public.ordenes_trabajo o on o.id = e.orden_id
    join public.visitas vi on vi.id = o.visita_id
    where e.orden_id = p_orden and e.revocado is null
  );
end $$;
revoke all on function public.enlace_portal_erp(uuid) from public, anon, authenticated, service_role;
grant execute on function public.enlace_portal_erp(uuid) to authenticated;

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
      ('20261207103100','portal_orden_cliente'),
      ('20261207103200','portal_vencimiento_revocacion');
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
