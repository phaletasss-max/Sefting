-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261223130000_reportes_programados.sql … 20261223130000_reportes_programados.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regclass('public.periodos_contables') is not null and to_regprocedure('public.estados_financieros_erp(text)') is not null) then
    raise exception 'Falta una migración anterior (20261223120000_registro_ventas_notas_parciales). Aplica primero las migraciones previas.';
  end if;
  if to_regclass('public.reportes_programados_erp') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261223130000_reportes_programados.sql
-- ---------------------------------------------------------------------

-- PT-35.3, 35.4, 35.5 y 36.3: reportes que se generan y envían solos por correo.
-- El administrador programa; la tarea diaria del servidor pregunta qué toca, reserva el envío
-- (uno por programa y periodo), pide los datos y anota el resultado. Un resultado incierto no
-- se reintenta; uno fallido antes de enviar, sí, hasta 7 veces.

create table public.reportes_programados_erp (
  id uuid primary key,
  reporte text not null,
  frecuencia text not null,
  destinatario text not null check (length(destinatario) <= 120
    and destinatario ~ '^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$'),
  activo boolean not null default true,
  creado timestamptz not null default now(),
  creado_por uuid not null references public.perfiles(id),
  check (
    (reporte = 'resumen_diario' and frecuencia = 'diaria')
    or (reporte in ('cxc','cxp') and frecuencia in ('diaria','semanal','mensual'))
    or (reporte in ('ventas','inventario','registros') and frecuencia = 'mensual')
    or (reporte = 'contador' and frecuencia = 'cierre'))
);
create unique index reportes_programados_unicos
  on public.reportes_programados_erp (reporte, frecuencia, lower(destinatario));

create table public.reportes_enviados_erp (
  id uuid primary key,
  programa_id uuid not null references public.reportes_programados_erp(id),
  periodo text not null check (length(periodo) between 7 and 12),
  estado text not null default 'reservado'
    check (estado in ('reservado','enviado','omitido','incierto','fallido')),
  intentos integer not null default 1 check (intentos between 1 and 7),
  detalle text check (length(detalle) <= 240),
  proveedor_id uuid,
  registrado timestamptz not null default clock_timestamp(),
  resuelto timestamptz,
  unique (programa_id, periodo),
  check ((estado = 'reservado') = (resuelto is null)),
  check ((estado = 'enviado') = (proveedor_id is not null))
);

do $$
declare t text;
begin
  foreach t in array array['reportes_programados_erp','reportes_enviados_erp'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy leer_%s on public.%I for select to authenticated using ((select privado.rol_sistema()) = ''admin'')', t, t);
  end loop;
end $$;
create trigger auditoria_reportes_programados after insert or update on public.reportes_programados_erp
  for each row execute function privado.registrar_auditoria();

create function public.programar_reporte_erp(p_id uuid, p_reporte text, p_frecuencia text, p_destinatario text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_destino text := lower(btrim(coalesce(p_destinatario, '')));
begin
  if auth.uid() is null or privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null then raise exception 'Solicitud inválida' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(202612230002);
  if exists (select 1 from public.reportes_programados_erp where id = p_id) then return; end if;
  if exists (select 1 from public.reportes_programados_erp r where r.reporte = p_reporte
      and r.frecuencia = p_frecuencia and lower(r.destinatario) = v_destino) then
    raise exception 'Ese reporte ya está programado para ese correo' using errcode = '22023';
  end if;
  if (select count(*) from public.reportes_programados_erp where activo) >= 20 then
    raise exception 'Hay 20 reportes activos; pausa uno antes de agregar otro' using errcode = '22023';
  end if;
  begin
    insert into public.reportes_programados_erp (id, reporte, frecuencia, destinatario, creado_por)
    values (p_id, p_reporte, p_frecuencia, v_destino, auth.uid());
  exception when check_violation or not_null_violation then
    raise exception 'Revisa el reporte, la frecuencia y el correo' using errcode = '22023';
  end;
end $$;

create function public.activar_reporte_programado_erp(p_id uuid, p_activo boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(202612230002);
  if p_activo and (select count(*) from public.reportes_programados_erp where activo and id <> p_id) >= 20 then
    raise exception 'Hay 20 reportes activos; pausa uno antes de activar otro' using errcode = '22023';
  end if;
  update public.reportes_programados_erp set activo = p_activo where id = p_id and p_activo is not null;
  if not found then raise exception 'Reporte no encontrado' using errcode = '22023'; end if;
end $$;

-- Periodo que toca hoy a cada programa. Los mensuales informan el mes anterior. El del contador
-- sale una vez por cierre: si el mes se reabre y se vuelve a cerrar, va como «AAAA-MM#2».
create function privado.periodos_reporte(p_programa public.reportes_programados_erp, p_hoy date)
returns setof text language sql stable security definer set search_path = '' as $$
  select case p_programa.frecuencia
    when 'diaria' then p_hoy::text
    when 'semanal' then date_trunc('week', p_hoy)::date::text
    else to_char(p_hoy - interval '1 month', 'YYYY-MM') end
  where p_programa.frecuencia <> 'cierre'
  union all
  select to_char(c.periodo, 'YYYY-MM') || case when c.n > 1 then '#' || c.n else '' end
  from (select k.periodo, k.reabierto, k.cerrado,
      row_number() over (partition by k.periodo order by k.cerrado) as n
    from public.periodos_contables k) c
  where p_programa.frecuencia = 'cierre' and c.reabierto is null and c.cerrado >= p_programa.creado
$$;

create function public.reportes_por_enviar_servicio()
returns table (programa uuid, reporte text, periodo text, destinatario text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.reporte, x.periodo, p.destinatario
  from public.reportes_programados_erp p
  cross join lateral privado.periodos_reporte(p, (now() at time zone 'America/Lima')::date) x(periodo)
  where p.activo and not exists (select 1 from public.reportes_enviados_erp e
    where e.programa_id = p.id and e.periodo = x.periodo and (e.estado <> 'fallido' or e.intentos >= 7))
  order by p.creado, x.periodo
  limit 20
$$;

create function public.reservar_reporte_servicio(p_programa uuid, p_periodo text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  perform pg_advisory_xact_lock(202612230002);
  if not exists (select 1 from public.reportes_por_enviar_servicio() r
      where r.programa = p_programa and r.periodo = p_periodo) then
    return null;
  end if;
  insert into public.reportes_enviados_erp (id, programa_id, periodo)
  values (gen_random_uuid(), p_programa, p_periodo)
  on conflict (programa_id, periodo) do update set estado = 'reservado', resuelto = null, detalle = null,
    intentos = public.reportes_enviados_erp.intentos + 1
  returning id into v_id;
  return v_id;
end $$;

create function privado.resumen_diario(p_hoy date) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'fecha', p_hoy - 1,
    'ventas', (select count(*) from public.ventas_taller v where v.anulada is null
      and (v.registrada at time zone 'America/Lima')::date = p_hoy - 1),
    'ventas_total', (select coalesce(sum(v.total), 0) from public.ventas_taller v where v.anulada is null
      and (v.registrada at time zone 'America/Lima')::date = p_hoy - 1),
    'cobros_total', (select coalesce(sum(c.importe), 0) from public.ventas_taller_cobros c
      where c.adelanto_id is null and (c.registrado at time zone 'America/Lima')::date = p_hoy - 1),
    'cajas_abiertas', (select count(*) from public.resumen_turnos_caja t where t.cerrada is null
      and (t.abierta at time zone 'America/Lima')::date < p_hoy),
    'pagos_vencidos', (select (public.reporte_cxp_erp('pendientes')->>'saldo_vencido')::numeric),
    'cobros_atrasados', (select coalesce(sum(s.v::numeric), 0) from jsonb_array_elements_text(
      public.cuentas_por_cobrar_erp('demo', null, '', null, 1, 0)->'saldos') with ordinality s(v, i) where s.i > 1),
    'stock_critico', (select count(*) from public.stock_critico_erp()),
    'cotizaciones_por_vencer', (select count(*) from public.resumen_cotizaciones_erp q where q.por_vencer))
$$;

-- Los reportes exigen un administrador con sesión y la tarea no la tiene. Solo dentro de esta
-- función, y solo para leer un envío reservado, se consultan en nombre de un administrador
-- activo: quien lo programó o, si ya no lo es, el administrador principal.
create function public.datos_reporte_servicio(p_envio uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_programa public.reportes_programados_erp;
  v_periodo text;
  v_admin uuid;
  v_sub text := current_setting('request.jwt.claim.sub', true);
  v_claims text := current_setting('request.jwt.claims', true);
  v_datos jsonb;
begin
  select left(e.periodo, 10) into v_periodo from public.reportes_enviados_erp e
  where e.id = p_envio and e.estado = 'reservado';
  if not found then raise exception 'Envío no reservado' using errcode = '22023'; end if;
  select p.* into v_programa from public.reportes_programados_erp p
  join public.reportes_enviados_erp e on e.programa_id = p.id where e.id = p_envio;
  select p.id into v_admin from public.perfiles p
  where p.rol = 'admin' and p.activo and not p.debe_cambiar_password
  order by (p.id = v_programa.creado_por) desc, p.es_raiz desc, p.id limit 1;
  if v_admin is null then raise exception 'No hay un administrador activo' using errcode = '22023'; end if;

  perform set_config('request.jwt.claim.sub', v_admin::text, true),
    set_config('request.jwt.claims', jsonb_build_object('sub', v_admin, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  v_datos := case v_programa.reporte
    when 'resumen_diario' then privado.resumen_diario(v_periodo::date)
    when 'cxc' then public.cuentas_por_cobrar_erp('demo', null, '', null, 10000, 0)
    when 'cxp' then public.reporte_cxp_erp('pendientes')
    when 'ventas' then public.reportes_ventas_gerencia('demo', v_periodo)
    when 'inventario' then public.reportes_inventario_gerencia(v_periodo)
    when 'registros' then jsonb_build_object('ventas', public.registro_ventas_erp(v_periodo),
      'compras', public.registro_compras_erp(v_periodo))
    when 'contador' then jsonb_build_object(
      'diario', public.libro_diario_erp(left(v_periodo, 7), left(v_periodo, 7)),
      'balance', public.balance_comprobacion_erp(left(v_periodo, 7), left(v_periodo, 7)),
      'estados', public.estados_financieros_erp(left(v_periodo, 7)),
      'ventas', public.registro_ventas_erp(left(v_periodo, 7)),
      'compras', public.registro_compras_erp(left(v_periodo, 7)))
  end;
  perform set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true),
    set_config('request.jwt.claims', coalesce(v_claims, ''), true);
  return v_datos;
end $$;

create function public.resolver_reporte_servicio(p_envio uuid, p_estado text, p_proveedor uuid, p_detalle text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_estado is null or p_estado not in ('enviado','omitido','incierto','fallido') then
    raise exception 'Estado inválido' using errcode = '22023';
  end if;
  update public.reportes_enviados_erp set estado = p_estado, proveedor_id = p_proveedor,
    detalle = left(p_detalle, 240), resuelto = clock_timestamp()
  where id = p_envio and estado = 'reservado';
  return found;
end $$;

revoke all on function privado.periodos_reporte(public.reportes_programados_erp, date),
  privado.resumen_diario(date),
  public.programar_reporte_erp(uuid, text, text, text),
  public.activar_reporte_programado_erp(uuid, boolean),
  public.reportes_por_enviar_servicio(),
  public.reservar_reporte_servicio(uuid, text),
  public.datos_reporte_servicio(uuid),
  public.resolver_reporte_servicio(uuid, text, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.programar_reporte_erp(uuid, text, text, text),
  public.activar_reporte_programado_erp(uuid, boolean) to authenticated;
grant execute on function public.reportes_por_enviar_servicio(),
  public.reservar_reporte_servicio(uuid, text),
  public.datos_reporte_servicio(uuid),
  public.resolver_reporte_servicio(uuid, text, uuid, text) to service_role;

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
      ('20261223130000','reportes_programados');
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
