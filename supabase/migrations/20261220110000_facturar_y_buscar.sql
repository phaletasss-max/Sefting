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
