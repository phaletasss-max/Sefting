-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261207103500_portal_documentos_cliente.sql … 20261207103500_portal_documentos_cliente.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.mantenimientos_por_avisar_erp(integer)') is not null) then
    raise exception 'Falta una migración anterior (20261207103400_recordatorios_mantenimiento). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.documentos_orden_publica(text, inet)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207103500_portal_documentos_cliente.sql
-- ---------------------------------------------------------------------

-- PT-25.2 · Fotos autorizadas y documentos en el portal del cliente.
--   · documentos_orden_publica(huella, ip): fotos vigentes marcadas «visible al cliente» (hasta 24,
--     sin nota interna), cotizaciones enviadas de la visita (última versión no borrador de cada
--     número: código, versión, estado, total y vigencia) y qué actas existen.
--     La ruta de cada foto solo la usa el servidor de la página para leerla de Storage; nunca se
--     envía al navegador.
--   · acta_orden_publica(huella, ip, tipo): los datos del acta de ingreso o de salida (con la
--     garantía de la orden) en la forma de acta_visita_erp, para generar el PDF. El documento del
--     cliente y del firmante va enmascarado, sin teléfono y sin nombres del personal.
--   · Ambas usan el mismo enlace vigente, vencimiento y límite por IP que ver_orden_publica
--     (PT-25.1 y PT-25.3) y solo las ejecuta service_role.

create function privado.orden_portal_vigente(p_huella text) returns uuid
language sql stable security definer set search_path = '' as $$
  select o.id
  from privado.enlaces_portal e
  join public.ordenes_trabajo o on o.id = e.orden_id
  join public.visitas vi on vi.id = o.visita_id
  where p_huella ~ '^[0-9a-f]{64}$' and e.huella = p_huella and e.revocado is null
    and privado.vence_enlace_portal(e, vi.salida) > clock_timestamp()
    and o.estado <> 'cancelado'
$$;
revoke all on function privado.orden_portal_vigente(text) from public, anon, authenticated, service_role;

create function privado.enmascarar_documento(p_documento text) returns text
language sql immutable set search_path = '' as $$
  select case
    when nullif(btrim(p_documento), '') is null then null
    when length(btrim(p_documento)) <= 3 then '***'
    else repeat('*', length(btrim(p_documento)) - 3) || right(btrim(p_documento), 3)
  end
$$;
revoke all on function privado.enmascarar_documento(text) from public, anon, authenticated, service_role;

create function public.documentos_orden_publica(p_huella text, p_ip inet) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_orden uuid;
  v_visita uuid;
begin
  if not privado.permitir_intento_enlace(p_ip) then return null; end if;
  v_orden := privado.orden_portal_vigente(p_huella);
  if v_orden is null then return null; end if;
  select o.visita_id into v_visita from public.ordenes_trabajo o where o.id = v_orden;
  return jsonb_build_object(
    'fotos', coalesce((
      select jsonb_agg(jsonb_build_object('ruta', f.ruta, 'momento', f.momento, 'tipo', f.tipo,
          'registrada', f.registrada)
        order by case f.momento when 'ingreso' then 1 when 'avance' then 2 else 3 end, f.registrada, f.id)
      from (
        select x.* from public.fotos_visita x
        where x.visita_id = v_visita and x.visible_cliente and x.anulada is null
        order by x.registrada desc, x.id
        limit 24
      ) f), '[]'::jsonb),
    'cotizaciones', coalesce((
      select jsonb_agg(jsonb_build_object('codigo', q.codigo, 'version', q.version, 'estado', q.estado,
          'total', q.total, 'vence', q.vence, 'creada', q.creada)
        order by q.numero)
      from (
        select distinct on (c.numero) c.*
        from public.cotizaciones_erp c
        where c.visita_id = v_visita and c.estado <> 'borrador'
        order by c.numero, c.version desc
      ) q), '[]'::jsonb),
    'actas', coalesce((
      select jsonb_agg(a.tipo order by a.tipo) from public.actas a where a.visita_id = v_visita
    ), '[]'::jsonb)
  );
end $$;
revoke all on function public.documentos_orden_publica(text, inet) from public, anon, authenticated, service_role;
grant execute on function public.documentos_orden_publica(text, inet) to service_role;

create function public.acta_orden_publica(p_huella text, p_ip inet, p_tipo text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_orden public.ordenes_trabajo;
  v_visita public.visitas;
  v_id uuid;
begin
  if not privado.permitir_intento_enlace(p_ip) then return null; end if;
  if p_tipo is null or p_tipo not in ('ingreso', 'salida') then return null; end if;
  v_id := privado.orden_portal_vigente(p_huella);
  if v_id is null then return null; end if;
  select * into v_orden from public.ordenes_trabajo where id = v_id;
  select * into v_visita from public.visitas where id = v_orden.visita_id;
  if not exists (select 1 from public.actas a where a.visita_id = v_visita.id and a.tipo = p_tipo) then
    return null;
  end if;
  return jsonb_build_object(
    'visita', jsonb_build_object('id', v_visita.id, 'ingreso', v_visita.ingreso, 'salida', v_visita.salida,
      'estado', v_visita.estado),
    'empresa', (
      select jsonb_build_object('nombre', e.nombre, 'nombre_comercial', e.nombre_comercial, 'ruc', e.ruc,
        'direccion', concat_ws(', ', nullif(e.direccion, ''), nullif(e.ciudad, '')), 'telefono', e.telefono)
      from public.empresa e where e.legacy_id = 'config-empresa'
    ),
    'cliente', (
      select jsonb_build_object('nombre', c.nombre, 'documento', privado.enmascarar_documento(c.documento),
        'telefono', null)
      from public.clientes c where c.id = v_visita.cliente_id
    ),
    'vehiculo', (
      select jsonb_build_object('placa', v.placa, 'marca', v.marca, 'modelo', v.modelo, 'anio', v.anio,
        'color', v.color, 'vin', v.vin)
      from public.vehiculos v where v.id = v_visita.vehiculo_id
    ),
    'actas', coalesce((
      select jsonb_agg(jsonb_build_object('tipo', a.tipo, 'registrada', a.registrada, 'kilometraje', a.kilometraje,
          'combustible', a.combustible, 'observaciones', a.observaciones, 'revision', a.revision,
          'firmante_nombre', a.firmante_nombre,
          'firmante_documento', privado.enmascarar_documento(a.firmante_documento),
          'firmante_calidad', a.firmante_calidad, 'conforme', a.conforme,
          'observacion_cliente', a.observacion_cliente, 'registrada_por', null)
        order by a.tipo)
      from public.actas a where a.visita_id = v_visita.id
    ), '[]'::jsonb),
    'cotizacion', (
      select jsonb_build_object('descripcion', q.descripcion, 'rechazada', q.rechazada is not null,
        'motivo_rechazo', q.motivo_rechazo)
      from public.cotizaciones q where q.visita_id = v_visita.id
    ),
    'orden', jsonb_build_object('descripcion', v_orden.descripcion, 'garantia_dias', v_orden.garantia_dias,
      'garantia_hasta', v_orden.garantia_hasta, 'mecanico', null, 'codigo', v_orden.codigo,
      'motivo_ingreso', v_orden.motivo_ingreso, 'problemas_reportados', v_orden.problemas_reportados),
    'trabajos', coalesce((
      select jsonb_agg(jsonb_build_object('tipo', i.tipo, 'descripcion', i.descripcion, 'cantidad', i.cantidad)
        order by i.orden)
      from public.ventas_taller_items i join public.ventas_taller v on v.id = i.venta_id
      where v.visita_id = v_visita.id and v.anulada is null
    ), '[]'::jsonb),
    'piezas_retiradas', case when p_tipo = 'salida' then coalesce((
      select jsonb_agg(jsonb_build_object('descripcion', p.descripcion, 'cantidad', p.cantidad, 'unidad', p.unidad,
          'cliente_se_lleva', p.cliente_se_lleva) order by p.registrada)
      from public.ot_piezas_retiradas p where p.orden_id = v_orden.id and p.anulada is null
    ), '[]'::jsonb) end
  );
end $$;
revoke all on function public.acta_orden_publica(text, inet, text) from public, anon, authenticated, service_role;
grant execute on function public.acta_orden_publica(text, inet, text) to service_role;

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
      ('20261207103500','portal_documentos_cliente');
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
