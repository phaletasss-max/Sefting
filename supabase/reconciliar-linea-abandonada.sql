-- =====================================================================
-- Sefting ERP · reconciliación de la línea abandonada (20261202050000-20261202090005)
--
-- Producción recibió 13 migraciones de una línea de desarrollo que main descartó.
-- Este script deja public y privado exactamente como los crean las migraciones de
-- main hasta 20261203002300, sin borrar datos:
--  * las 26 tablas y la vista de esa línea pasan, con sus filas, al esquema archivo_codex;
--  * antes de quitar las columnas que añadió a tablas de main, guarda una copia
--    completa de cada tabla afectada en archivo_codex.<esquema>__<tabla>__previo;
--  * devuelve productos.costo desde producto_costos;
--  * restaura funciones, columnas calculadas, restricciones, índices, triggers,
--    políticas y permisos de main.
-- Generado por comparación de catálogos; una transacción: si algo falla, no cambia nada.
-- =====================================================================

begin;

do $$
begin
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261203002300') then
    raise exception 'Falta 20261203002300_entrega_con_saldo: esta base no es la esperada.';
  end if;
  if to_regclass('public.materiales_orden') is null or to_regnamespace('archivo_codex') is not null then
    raise exception 'La línea abandonada ya está reconciliada o no está presente.';
  end if;
end $$;

create schema archivo_codex;
revoke all on schema archivo_codex from public, anon, authenticated, service_role;
create table archivo_codex.public__actas__previo as table public.actas;
create table archivo_codex.public__cotizaciones__previo as table public.cotizaciones;
create table archivo_codex.public__existencias__previo as table public.existencias;
create table archivo_codex.public__ordenes_trabajo__previo as table public.ordenes_trabajo;
create table archivo_codex.public__productos__previo as table public.productos;
create table archivo_codex.public__visitas__previo as table public.visitas;
alter table public.productos add column costo numeric;
update public.productos p set costo = c.costo from public.producto_costos c where c.id = p.id;
drop trigger auditoria_productos_erp on public.productos;
drop trigger auditoria_existencias on public.existencias;
drop trigger proteger_existencias on public.existencias;
drop trigger proteger_cotizacion on public.cotizaciones;
drop trigger historial_cotizacion on public.cotizaciones;
drop trigger proteger_producto_erp on public.productos;
drop trigger preparar_acta_erp on public.actas;
drop trigger vincular_acta_orden on public.ordenes_trabajo;
drop trigger proteger_acta_erp on public.actas;
drop trigger consumir_al_iniciar_orden on public.ordenes_trabajo;
drop policy sefting_actas_select on storage.objects;
drop policy sefting_actas_insert on storage.objects;
drop policy sefting_cpe_demo_select on storage.objects;
alter view public.materiales_orden set schema archivo_codex;
alter table public.producto_costos set schema archivo_codex;
alter table public.categorias_catalogo set schema archivo_codex;
alter table public.configuracion_erp set schema archivo_codex;
alter table public.almacenes set schema archivo_codex;
alter table public.cotizacion_items set schema archivo_codex;
alter table public.cotizacion_historial set schema archivo_codex;
alter table public.movimientos_kardex set schema archivo_codex;
alter table public.orden_trabajo_items set schema archivo_codex;
alter table public.correlativos_internos set schema archivo_codex;
alter table public.documentos_stock set schema archivo_codex;
alter table public.cotizacion_anulaciones set schema archivo_codex;
alter table public.valor_existencias set schema archivo_codex;
alter table public.acta_evidencias set schema archivo_codex;
alter table public.conciliaciones_valor_stock set schema archivo_codex;
alter table public.configuracion_consumo_erp set schema archivo_codex;
alter table public.consumos_orden set schema archivo_codex;
alter table public.preparacion_cpe_items set schema archivo_codex;
alter table public.reversiones_consumo_orden set schema archivo_codex;
alter table public.preparaciones_cpe set schema archivo_codex;
alter table public.preparacion_cpe_descartes set schema archivo_codex;
alter table public.series_cpe_demo set schema archivo_codex;
alter table public.emisiones_cpe_demo set schema archivo_codex;
alter table public.respuestas_cpe_demo set schema archivo_codex;
alter table public.archivos_cpe_demo set schema archivo_codex;
alter table public.historial_erp_legacy set schema archivo_codex;
alter table public.historial_mantenimientos_legacy set schema archivo_codex;
alter table public.productos drop constraint if exists productos_categoria_fk cascade;
alter table public.existencias drop constraint if exists existencias_almacen_legacy_id_fkey cascade;
alter table public.cotizaciones drop constraint if exists cotizaciones_cotizacion_padre_id_fkey cascade;
alter table public.cotizaciones drop constraint if exists cotizaciones_autor_id_fkey cascade;
alter table public.cotizaciones drop constraint if exists cotizaciones_descuento_autorizado_por_fkey cascade;
alter table public.ordenes_trabajo drop constraint if exists ordenes_trabajo_cotizacion_id_visita_id_fkey cascade;
alter table public.actas drop constraint if exists actas_orden_id_visita_id_fkey cascade;
alter table public.actas drop constraint if exists actas_cerrada_por_fkey cascade;
alter table public.productos drop constraint if exists productos_id_key cascade;
alter table public.productos drop constraint if exists productos_codigo_formato cascade;
alter table public.productos drop constraint if exists productos_codigo_unico cascade;
alter table public.productos drop constraint if exists productos_stock_minimo_check cascade;
alter table public.productos drop constraint if exists productos_control_stock cascade;
alter table public.productos drop constraint if exists productos_precio_valido cascade;
alter table public.existencias drop constraint if exists existencias_id_key cascade;
alter table public.cotizaciones drop constraint if exists cotizaciones_tasa_igv_check cascade;
alter table public.cotizaciones drop constraint if exists cotizaciones_estado_check cascade;
alter table public.cotizaciones drop constraint if exists cotizaciones_revision_check cascade;
alter table public.cotizaciones drop constraint if exists cotizaciones_correlativo_key cascade;
alter table public.cotizaciones drop constraint if exists cotizaciones_descuento_total_check cascade;
alter table public.cotizaciones drop constraint if exists cotizaciones_visita_id_revision_key cascade;
alter table public.cotizaciones drop constraint if exists cotizaciones_id_visita_id_key cascade;
alter table public.visitas drop constraint if exists visitas_estado_check cascade;
alter table public.ordenes_trabajo drop constraint if exists ordenes_trabajo_cotizacion_id_key cascade;
alter table public.ordenes_trabajo drop constraint if exists ordenes_trabajo_correlativo_key cascade;
alter table public.ordenes_trabajo drop constraint if exists ordenes_trabajo_id_visita_id_key cascade;
alter table public.actas drop constraint if exists actas_correlativo_key cascade;
alter table public.actas drop constraint if exists actas_checklist_check cascade;
drop index if exists public.visitas_reporte_ingreso;
drop index if exists public.visitas_reporte_salida;
drop index if exists public.cotizaciones_reporte_creada;
alter table public.existencias drop column if exists id cascade;
alter table public.cotizaciones drop column if exists igv cascade;
alter table public.cotizaciones drop column if exists total cascade;
alter table public.actas drop column if exists orden_id cascade;
alter table public.cotizaciones drop column if exists precio_incluye_igv cascade;
alter table public.actas drop column if exists correlativo cascade;
alter table public.cotizaciones drop column if exists tasa_igv cascade;
alter table public.actas drop column if exists checklist cascade;
alter table public.productos drop column if exists id cascade;
alter table public.cotizaciones drop column if exists estado cascade;
alter table public.ordenes_trabajo drop column if exists iniciada_en cascade;
alter table public.productos drop column if exists codigo cascade;
alter table public.ordenes_trabajo drop column if exists cancelada_en cascade;
alter table public.cotizaciones drop column if exists revision cascade;
alter table public.actas drop column if exists condicion cascade;
alter table public.ordenes_trabajo drop column if exists motivo_cancelacion cascade;
alter table public.cotizaciones drop column if exists cotizacion_padre_id cascade;
alter table public.productos drop column if exists controla_stock cascade;
alter table public.actas drop column if exists firmante cascade;
alter table public.cotizaciones drop column if exists vigente_hasta cascade;
alter table public.actas drop column if exists conformidad cascade;
alter table public.ordenes_trabajo drop column if exists cotizacion_id cascade;
alter table public.productos drop column if exists afecto_igv cascade;
alter table public.productos drop column if exists stock_minimo cascade;
alter table public.ordenes_trabajo drop column if exists correlativo cascade;
alter table public.actas drop column if exists cerrada_en cascade;
alter table public.cotizaciones drop column if exists correlativo cascade;
alter table public.productos drop column if exists publicar_web cascade;
alter table public.actas drop column if exists cerrada_por cascade;
alter table public.cotizaciones drop column if exists autor_id cascade;
alter table public.cotizaciones drop column if exists requiere_admin cascade;
alter table public.cotizaciones drop column if exists descuento_autorizado_por cascade;
alter table public.cotizaciones drop column if exists heredada cascade;
alter table public.cotizaciones drop column if exists descuento_total cascade;
alter function public.descartar_preparacion_cpe_erp(p_id uuid, p_motivo text) set schema archivo_codex;
alter function public.guardar_categoria_erp(p_id uuid, p_nombre text, p_activo boolean) set schema archivo_codex;
alter function public.eliminar_categoria_erp(p_id uuid) set schema archivo_codex;
alter function public.detalle_catalogo_erp(producto uuid) set schema archivo_codex;
alter function public.listar_catalogo_erp(termino text, clase text, pagina integer) set schema archivo_codex;
alter function public.guardar_catalogo_erp(p jsonb) set schema archivo_codex;
alter function public.guardar_configuracion_erp(igv numeric, descuento numeric, vigencia integer, negativo boolean, incluye_igv boolean, exigir_acta boolean) set schema archivo_codex;
alter function privado.proteger_existencias() set schema archivo_codex;
alter function privado.kardex_inmutable() set schema archivo_codex;
alter function public.ajustar_stock_erp(existencia uuid, delta numeric, razon text) set schema archivo_codex;
alter function public.listar_saldos_erp(termino text) set schema archivo_codex;
alter function public.cerrar_apertura_legacy_erp(confirmacion text) set schema archivo_codex;
alter function public.abrir_saldo_erp(producto uuid, almacen uuid, delta numeric, razon text) set schema archivo_codex;
alter function privado.siguiente_correlativo(p_tipo text) set schema archivo_codex;
alter function public.anular_cotizacion_erp(documento uuid, motivo text) set schema archivo_codex;
alter function privado.proteger_producto_erp() set schema archivo_codex;
alter function public.actualizar_vencimientos_erp(p_visita uuid, p_documento uuid) set schema archivo_codex;
alter function public.configurar_correlativo_erp(p_tipo text, p_prefijo text, p_digitos integer) set schema archivo_codex;
alter function public.guardar_cotizacion_erp(p jsonb) set schema archivo_codex;
alter function public.estado_cotizacion_erp(documento uuid, accion text, motivo text) set schema archivo_codex;
alter function public.convertir_cotizacion_orden(documento uuid, mecanico uuid, instrucciones text, garantia integer) set schema archivo_codex;
alter function privado.proteger_cotizacion() set schema archivo_codex;
alter function privado.proteger_cotizacion_item() set schema archivo_codex;
alter function privado.historial_cotizacion() set schema archivo_codex;
alter function privado.mecanico_acta_asignada(documento uuid) set schema archivo_codex;
alter function public.guardar_acta_erp(documento uuid, p jsonb) set schema archivo_codex;
alter function public.reservar_evidencia_acta(documento uuid, p_clase text, p_mime text, p_bytes integer) set schema archivo_codex;
alter function public.confirmar_evidencia_acta(ruta text, exito boolean) set schema archivo_codex;
alter function public.cerrar_acta_erp(documento uuid) set schema archivo_codex;
alter function public.puede_leer_evidencia_acta(ruta text) set schema archivo_codex;
alter function public.puede_subir_evidencia_acta(ruta text) set schema archivo_codex;
alter function privado.preparar_acta_erp() set schema archivo_codex;
alter function privado.vincular_acta_orden() set schema archivo_codex;
alter function privado.proteger_acta_erp() set schema archivo_codex;
alter function privado.validar_kardex_orden() set schema archivo_codex;
alter function public.iniciar_orden_erp(documento uuid) set schema archivo_codex;
alter function public.cancelar_orden_erp(documento uuid, motivo text) set schema archivo_codex;
alter function public.evidencias_orden_erp(documento uuid) set schema archivo_codex;
alter function privado.aplicar_movimiento_stock(eid uuid, variacion numeric, clase text, doc uuid, razon text) set schema archivo_codex;
alter function privado.consumir_al_iniciar_orden() set schema archivo_codex;
alter function privado.registrar_documento_stock(p_solicitud uuid, p_tipo text, p_origen uuid, p_destino uuid, p_cantidad numeric, p_motivo text) set schema archivo_codex;
alter function public.revertir_documento_stock(p_documento uuid, p_solicitud uuid, p_motivo text) set schema archivo_codex;
alter function public.guardar_almacen_erp(p_id uuid, p_nombre text, p_activo boolean) set schema archivo_codex;
alter function public.consultar_kardex_erp(p_producto uuid, p_almacen uuid, p_pagina integer) set schema archivo_codex;
alter function privado.valorar_movimiento_stock() set schema archivo_codex;
alter function privado.costo_documento_stock() set schema archivo_codex;
alter function public.registrar_documento_stock(p_solicitud uuid, p_tipo text, p_origen uuid, p_destino uuid, p_cantidad numeric, p_motivo text, p_costo numeric) set schema archivo_codex;
alter function privado.movimiento_consumo_orden(eid uuid, variacion numeric, clase text, orden uuid, motivo text) set schema archivo_codex;
alter function public.consultar_valorizacion_erp(p_termino text, p_pagina integer) set schema archivo_codex;
alter function public.configurar_consumo_orden_erp(p_activo boolean, p_almacen uuid) set schema archivo_codex;
alter function public.conciliar_valor_stock_erp(p_existencia uuid, p_costo numeric, p_motivo text) set schema archivo_codex;
alter function public.consultar_alertas_stock_erp(p_pagina integer) set schema archivo_codex;
alter function public.revertir_y_cancelar_orden_erp(p_orden uuid, p_motivo text) set schema archivo_codex;
alter function privado.proteger_preparacion_cpe() set schema archivo_codex;
alter function privado.ruc_formato_valido(p text) set schema archivo_codex;
alter function public.preparar_cpe_erp(p_solicitud uuid, p_orden uuid, p_tipo text, p_doc_tipo text, p_documento text, p_nombre text, p_forma text, p_pendiente numeric, p_vencimiento date) set schema archivo_codex;
alter function public.reservar_emision_demo_erp(p_preparacion uuid, p_serie text, p_ruc text) set schema archivo_codex;
alter function public.registrar_respuesta_cpe_demo_erp(p_emision uuid, p_operacion text, p_http integer, p_respuesta jsonb) set schema archivo_codex;
alter function public.puede_leer_archivo_cpe_demo(p_objeto text) set schema archivo_codex;
alter function public.registrar_archivo_cpe_demo_erp(p_emision uuid, p_clase text, p_sha256 text, p_bytes integer) set schema archivo_codex;
alter function privado.bloquear_descarte_cpe_demo() set schema archivo_codex;
alter function privado.proteger_emision_cpe_demo() set schema archivo_codex;
alter function public.resumen_mensual_erp(p_mes date) set schema archivo_codex;

alter table public.cotizaciones add column igv numeric(12,2) generated always as (round((subtotal * 0.18), 2)) stored;
alter table public.cotizaciones add column total numeric(12,2) generated always as (round((subtotal * 1.18), 2)) stored;
create view public.cotizaciones_para_venta with (security_invoker=true) as SELECT q.visita_id,
    q.descripcion,
    q.subtotal,
    q.igv,
    q.total,
    q.creada,
    v.placa,
    c.nombre AS cliente
   FROM (((cotizaciones q
     JOIN visitas vi ON ((vi.id = q.visita_id)))
     JOIN vehiculos v ON ((v.id = vi.vehiculo_id)))
     JOIN clientes c ON ((c.id = vi.cliente_id)))
  WHERE ((vi.estado = ANY (ARRAY['aprobado'::text, 'en_proceso'::text, 'listo'::text, 'entregado'::text])) AND (q.subtotal > (0)::numeric) AND (q.rechazada IS NULL) AND (NOT (EXISTS ( SELECT 1
           FROM ventas_taller vt
          WHERE ((vt.visita_id = vi.id) AND (vt.anulada IS NULL))))));
alter table public.visitas add constraint visitas_estado_check CHECK ((estado = ANY (ARRAY['ingresado'::text, 'cotizado'::text, 'aprobado'::text, 'en_proceso'::text, 'listo'::text, 'entregado'::text])));
alter table public.cotizaciones add constraint cotizaciones_visita_id_key UNIQUE (visita_id);
drop function public.importar_catalogo_legacy(datos jsonb);
CREATE OR REPLACE FUNCTION public.importar_catalogo_legacy(datos jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  perform pg_catalog.pg_advisory_xact_lock(202611300002);

  insert into public.empresa
  select e.* from pg_catalog.jsonb_populate_record(null::public.empresa, datos->'empresa') e
  on conflict (legacy_id) do update set
    nombre = excluded.nombre, nombre_comercial = excluded.nombre_comercial, ruc = excluded.ruc,
    direccion = excluded.direccion, ciudad = excluded.ciudad, telefono = excluded.telefono,
    whatsapp = excluded.whatsapp, email = excluded.email, rubro = excluded.rubro, eslogan = excluded.eslogan;

  -- Clear slugs first so reassignment across two legacy rows works atomically.
  update public.productos set slug = null where legacy_id in (
    select p.legacy_id from pg_catalog.jsonb_populate_recordset(null::public.productos, datos->'productos') p
  );

  insert into public.productos
  select p.* from pg_catalog.jsonb_populate_recordset(null::public.productos, datos->'productos') p
  on conflict (legacy_id) do update set
    slug = excluded.slug, nombre = excluded.nombre, categoria = excluded.categoria,
    marca = excluded.marca, descripcion = excluded.descripcion, unidad = excluded.unidad,
    tipo = excluded.tipo, activo = excluded.activo, costo = excluded.costo,
    precio_minorista = excluded.precio_minorista, proveedor_legacy_id = excluded.proveedor_legacy_id;

  -- Stock is a complete snapshot for products included in the import.
  delete from public.existencias e where e.producto_legacy_id in (
    select p.legacy_id from pg_catalog.jsonb_populate_recordset(null::public.productos, datos->'productos') p
  ) and not exists (
    select 1 from pg_catalog.jsonb_populate_recordset(null::public.existencias, datos->'existencias') s
    where s.legacy_id = e.legacy_id
  );

  insert into public.existencias
  select s.* from pg_catalog.jsonb_populate_recordset(null::public.existencias, datos->'existencias') s
  on conflict (legacy_id) do update set
    producto_legacy_id = excluded.producto_legacy_id, almacen_legacy_id = excluded.almacen_legacy_id,
    fisico = excluded.fisico;
end;
$function$;
grant insert on public.existencias to service_role;
grant update on public.existencias to service_role;
grant delete on public.existencias to service_role;
grant select on public.cotizaciones_para_venta to authenticated;
revoke execute on function public.importar_catalogo_legacy(datos jsonb) from public;
grant execute on function public.importar_catalogo_legacy(datos jsonb) to service_role;
-- Definición exacta de todas las funciones de main (idempotente).
CREATE OR REPLACE FUNCTION public.iniciar_envio_cpe(p_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  update public.cpe_ventas_erp set estado = 'enviando', actualizada = now()
  where id = p_id and estado = 'preparado' and fecha_emision = (now() at time zone 'America/Lima')::date;
  return found;
end $function$;
CREATE OR REPLACE FUNCTION public.buscar_productos_sistema(termino text)
 RETURNS TABLE(slug text, nombre text, categoria text, marca text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select p.slug,p.nombre,p.categoria,p.marca from public.productos p
 where privado.rol_sistema() in ('admin','caja','vendedor') and length(trim(termino)) between 2 and 80
 and p.activo and (strpos(lower(p.nombre),lower(trim(termino)))>0 or strpos(lower(p.marca),lower(trim(termino)))>0)
 order by p.nombre,p.legacy_id limit 30
$function$;
CREATE OR REPLACE FUNCTION public.buscar_vehiculos_sistema(termino text)
 RETURNS TABLE(id uuid, placa text, propietario text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select v.id,v.placa,c.nombre from public.vehiculos v join public.clientes c on c.id=v.cliente_id
 where length(trim(termino)) between 2 and 80 and (
 strpos(v.placa,upper(regexp_replace(trim(termino),'[- ]','','g')))>0 and regexp_replace(trim(termino),'[- ]','','g')<>''
 or strpos(lower(c.nombre),lower(trim(termino)))>0 or c.documento=trim(termino))
 order by v.placa limit 30
$function$;
CREATE OR REPLACE FUNCTION public.cpe_por_consultar()
 RETURNS TABLE(id uuid, venta_id uuid, serie text, numero integer, estado text, actualizada timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select c.id, c.venta_id, c.serie, c.numero, c.estado, c.actualizada
  from public.cpe_ventas_erp c
  where privado.rol_sistema() = 'admin' and c.estado in ('enviando', 'pendiente', 'incierto')
  order by c.actualizada;
$function$;
CREATE OR REPLACE FUNCTION public.importar_catalogo_legacy(datos jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  perform pg_catalog.pg_advisory_xact_lock(202611300002);

  insert into public.empresa
  select e.* from pg_catalog.jsonb_populate_record(null::public.empresa, datos->'empresa') e
  on conflict (legacy_id) do update set
    nombre = excluded.nombre, nombre_comercial = excluded.nombre_comercial, ruc = excluded.ruc,
    direccion = excluded.direccion, ciudad = excluded.ciudad, telefono = excluded.telefono,
    whatsapp = excluded.whatsapp, email = excluded.email, rubro = excluded.rubro, eslogan = excluded.eslogan;

  -- Clear slugs first so reassignment across two legacy rows works atomically.
  update public.productos set slug = null where legacy_id in (
    select p.legacy_id from pg_catalog.jsonb_populate_recordset(null::public.productos, datos->'productos') p
  );

  insert into public.productos
  select p.* from pg_catalog.jsonb_populate_recordset(null::public.productos, datos->'productos') p
  on conflict (legacy_id) do update set
    slug = excluded.slug, nombre = excluded.nombre, categoria = excluded.categoria,
    marca = excluded.marca, descripcion = excluded.descripcion, unidad = excluded.unidad,
    tipo = excluded.tipo, activo = excluded.activo, costo = excluded.costo,
    precio_minorista = excluded.precio_minorista, proveedor_legacy_id = excluded.proveedor_legacy_id;

  -- Stock is a complete snapshot for products included in the import.
  delete from public.existencias e where e.producto_legacy_id in (
    select p.legacy_id from pg_catalog.jsonb_populate_recordset(null::public.productos, datos->'productos') p
  ) and not exists (
    select 1 from pg_catalog.jsonb_populate_recordset(null::public.existencias, datos->'existencias') s
    where s.legacy_id = e.legacy_id
  );

  insert into public.existencias
  select s.* from pg_catalog.jsonb_populate_recordset(null::public.existencias, datos->'existencias') s
  on conflict (legacy_id) do update set
    producto_legacy_id = excluded.producto_legacy_id, almacen_legacy_id = excluded.almacen_legacy_id,
    fisico = excluded.fisico;
end;
$function$;
CREATE OR REPLACE FUNCTION privado.rol_sistema()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select p.rol from public.perfiles p where p.id=auth.uid() and p.activo and not p.debe_cambiar_password
 and (p.rol <> 'admin' or auth.jwt()->>'aal'='aal2')
$function$;
CREATE OR REPLACE FUNCTION privado.registrar_auditoria()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 insert into public.auditoria(actor_id,tabla,registro_id,operacion,antes,despues)
 values(auth.uid(),tg_table_name,coalesce(new.id, old.id),tg_op,
 case when tg_op<>'INSERT' then to_jsonb(old) end,
 case when tg_op<>'DELETE' then to_jsonb(new) end);
 return coalesce(new,old);
end;
$function$;
CREATE OR REPLACE FUNCTION privado.password_actualizado()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 update public.perfiles set debe_cambiar_password=false
 where id=new.id and debe_cambiar_password;
 return new;
end;
$function$;
CREATE OR REPLACE FUNCTION privado.proteger_apertura_stock_erp()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if tg_op = 'UPDATE' and old is not distinct from new then return new; end if;
  if tg_op = 'INSERT' and exists (
    select 1 from public.existencias e where e.legacy_id = new.legacy_id
      and e.producto_legacy_id = new.producto_legacy_id and e.almacen_legacy_id = new.almacen_legacy_id
      and e.fisico = new.fisico
  ) then return new; end if;

  perform p.legacy_id from public.productos p
  where p.legacy_id = any(array[
    case when tg_op <> 'INSERT' then old.producto_legacy_id end,
    case when tg_op <> 'DELETE' then new.producto_legacy_id end
  ]) order by p.legacy_id collate "C" for no key update;

  if (tg_op <> 'INSERT' and exists (
    select 1 from public.stock_operativo_saldos s
    where s.producto_id = old.producto_legacy_id and s.almacen = old.almacen_legacy_id
  )) or (tg_op <> 'DELETE' and exists (
    select 1 from public.stock_operativo_saldos s
    where s.producto_id = new.producto_legacy_id and s.almacen = new.almacen_legacy_id
  )) then
    raise exception 'La apertura de un repuesto con movimientos no se puede volver a importar' using errcode = '22023';
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end $function$;
CREATE OR REPLACE FUNCTION public.mecanicos_taller()
 RETURNS TABLE(id uuid, nombre text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select p.id,p.nombre from public.perfiles p where privado.rol_sistema() in ('admin','vendedor') and p.rol='mecanico' and p.activo order by p.nombre
$function$;
CREATE OR REPLACE FUNCTION public.registrar_vehiculo(p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  propietario uuid;
  vehiculo uuid;
  documento text := nullif(trim(p->>'documento'), '');
  documento_clave text := privado.normalizar_documento_cliente(documento);
  coincidencias uuid[];
  hay_inactivos boolean;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Operación no autorizada';
  end if;

  propietario := nullif(p->>'cliente_id', '')::uuid;
  if propietario is not null then
    if not exists (select 1 from public.clientes where id = propietario and activo) then
      raise exception 'Propietario inválido';
    end if;
  elsif documento_clave is not null then
    -- Serialize registrations for this document and retain legacy rows and their links.
    perform pg_advisory_xact_lock(hashtextextended('cliente-documento:' || documento_clave, 0));
    select array_agg(c.id) filter (where c.activo), coalesce(bool_or(not c.activo), false)
    into coincidencias, hay_inactivos
    from public.clientes c where c.documento_normalizado = documento_clave;

    case
      when cardinality(coincidencias) > 1 then
        raise exception using errcode = 'SF001', message = 'El documento corresponde a más de un propietario activo';
      when cardinality(coincidencias) = 1 then
        propietario := coincidencias[1];
      when hay_inactivos then
        raise exception using errcode = 'SF002', message = 'El documento corresponde a un propietario inactivo';
      else
        documento := documento_clave;
    end case;
  end if;

  if propietario is null then
    if coalesce(length(trim(p->>'nombre')), 0) not between 2 and 120 then
      raise exception using errcode = 'SF003', message = 'Nombre del nuevo propietario inválido';
    end if;
    insert into public.clientes(nombre, documento, telefono)
    values(trim(p->>'nombre'), documento, nullif(trim(p->>'telefono'), ''))
    returning id into propietario;
  end if;

  if coalesce(length(trim(p->>'marca')), 0) not between 1 and 80
     or coalesce(length(trim(p->>'modelo')), 0) not between 1 and 80 then
    raise exception 'Vehículo inválido';
  end if;
  insert into public.vehiculos(cliente_id, placa, marca, modelo, kilometraje, anio, color, vin)
  values(propietario, upper(regexp_replace(p->>'placa', '[- ]', '', 'g')), trim(p->>'marca'), trim(p->>'modelo'),
    (p->>'kilometraje')::int, nullif(p->>'anio', '')::int, nullif(p->>'color', ''), nullif(p->>'vin', ''))
  returning id into vehiculo;
  return vehiculo;
end $function$;
CREATE OR REPLACE FUNCTION public.avanzar_visita(p jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare visita public.visitas; rol text; siguiente text; km integer; asignado uuid; garantia integer; v_acta jsonb;
begin
 rol:=coalesce(privado.rol_sistema(),'');
 if rol not in ('admin','vendedor','mecanico') then raise exception 'Operación no autorizada'; end if;
 select * into strict visita from public.visitas where id=(p->>'id')::uuid for update;
 siguiente:=p->>'estado';
 if rol='mecanico' and (visita.operador_id is distinct from auth.uid() or siguiente is distinct from 'listo') then raise exception 'Operación no autorizada'; end if;
 if siguiente='cotizado' and visita.estado='ingresado' and rol in ('admin','vendedor') then
  if not (length(trim(p->>'descripcion')) between 2 and 1000) then raise exception 'Descripción inválida'; end if;
  insert into public.cotizaciones(visita_id,vehiculo_id,cliente_id,descripcion,subtotal)
  values(visita.id,visita.vehiculo_id,visita.cliente_id,trim(p->>'descripcion'),(p->>'subtotal')::numeric);
 elsif siguiente='aprobado' and visita.estado='cotizado' and rol in ('admin','vendedor') then
  null;
 elsif siguiente='en_proceso' and visita.estado='aprobado' and rol in ('admin','vendedor') then
  if coalesce(length(trim(p->>'instrucciones')),0) not between 2 and 1000 then raise exception 'Instrucciones inválidas'; end if;
  asignado:=(p->>'operador_id')::uuid;
  garantia:=coalesce((p->>'garantia_dias')::int,0);
  if not exists(select 1 from public.perfiles p_mech where p_mech.id=asignado and p_mech.activo and p_mech.rol='mecanico') then raise exception 'Operador inválido'; end if;
  insert into public.ordenes_trabajo(visita_id,vehiculo_id,cliente_id,operador_id,descripcion,placa,garantia_dias)
  select visita.id,visita.vehiculo_id,visita.cliente_id,asignado,trim(p->>'instrucciones'),v.placa,garantia
  from public.cotizaciones c join public.vehiculos v on v.id=visita.vehiculo_id where c.visita_id=visita.id;
  update public.visitas set operador_id=asignado where id=visita.id;
 elsif siguiente='listo' and visita.estado='en_proceso' then
  update public.ordenes_trabajo set finalizada=now() where visita_id=visita.id;
 elsif siguiente='entregado' and visita.estado='listo' and rol in ('admin','vendedor') then
  km:=(p->>'kilometraje')::int;
  if km is null or km<visita.kilometraje then raise exception 'Kilometraje inválido'; end if;
  v_acta:=privado.datos_acta(p,'salida');
  insert into public.actas(visita_id,vehiculo_id,cliente_id,tipo,kilometraje,combustible,observaciones,
    revision,firmante_nombre,firmante_documento,firmante_calidad,conforme,observacion_cliente,registrada_por)
  values(visita.id,visita.vehiculo_id,visita.cliente_id,'salida',km,v_acta->>'combustible',left(coalesce(p->>'observaciones',''),2000),
    v_acta->'revision',v_acta->>'firmante_nombre',v_acta->>'firmante_documento',v_acta->>'firmante_calidad',
    (v_acta->>'conforme')::boolean,v_acta->>'observacion_cliente',auth.uid());
  update public.vehiculos set kilometraje=km where id=visita.vehiculo_id;
  update public.ordenes_trabajo set garantia_hasta=(now() at time zone 'America/Lima')::date+garantia_dias
  where visita_id=visita.id and garantia_dias>0;
  update public.visitas set salida=now() where id=visita.id;
 else raise exception 'Transición inválida'; end if;
 update public.visitas set estado=siguiente where id=visita.id;
end $function$;
CREATE OR REPLACE FUNCTION public.programar_mantenimiento(visita uuid, detalle text, siguiente_km integer, siguiente_fecha date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare vehiculo uuid;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Operación no autorizada';
  end if;
  select v.vehiculo_id into vehiculo from public.visitas v where v.id = visita;
  if not found then raise exception 'Visita entregada no disponible'; end if;
  return public.programar_mantenimiento_vehiculo(vehiculo, visita, detalle, siguiente_km, siguiente_fecha);
end $function$;
CREATE OR REPLACE FUNCTION public.resolver_mantenimiento(registro uuid, nuevo_estado text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if coalesce(privado.rol_sistema(),'') not in ('admin','vendedor') then raise exception 'Operación no autorizada'; end if;
  if nuevo_estado is null or nuevo_estado not in ('atendido','anulado') then raise exception 'Estado inválido'; end if;
  update public.mantenimientos set estado=nuevo_estado where id=registro and estado='programado';
  if not found then raise exception 'Mantenimiento no disponible'; end if;
end $function$;
CREATE OR REPLACE FUNCTION public.consultar_existencias_sistema(termino text, pagina integer)
 RETURNS TABLE(nombre text, categoria text, marca text, unidad text, existencia numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select p.nombre, p.categoria, p.marca, p.unidad,
    coalesce((select sum(e.fisico) from public.existencias e where e.producto_legacy_id = p.legacy_id), 0)
      + coalesce((select sum(s.ajuste_neto) from public.stock_operativo_saldos s where s.producto_id = p.legacy_id), 0)
  from public.productos p
  where (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
    and p.tipo = 'almacenable' and length(trim(p.nombre)) > 0
    and coalesce(length(termino), 0) <= 80
    and (coalesce(trim(termino), '') = ''
      or strpos(lower(p.nombre), lower(trim(termino))) > 0
      or strpos(lower(p.marca), lower(trim(termino))) > 0)
  order by p.nombre, p.legacy_id
  limit 26 offset ((greatest(1, least(coalesce(pagina, 1), 1000)) - 1) * 25);
$function$;
CREATE OR REPLACE FUNCTION public.registrar_documento_servicio(p_id uuid, p_visita uuid, p_tipo text, p_receptor text, p_documento text, p_detalle text, p_subtotal numeric, p_impuesto numeric)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_placa text;
  v_id uuid;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if scale(p_subtotal) > 2 or scale(p_impuesto) > 2 then
    raise exception 'Importe con más de dos decimales' using errcode = '22023';
  end if;
  select ve.placa into strict v_placa
  from public.visitas vi join public.vehiculos ve on ve.id = vi.vehiculo_id
  where vi.id = p_visita;

  insert into public.documentos_servicio
    (id, visita_id, tipo, creado_por, placa, receptor, documento, detalle, subtotal, impuesto)
  values
    (p_id, p_visita, p_tipo, auth.uid(), v_placa, btrim(p_receptor),
     nullif(btrim(p_documento), ''), btrim(p_detalle), p_subtotal, p_impuesto)
  on conflict (id) do nothing returning id into v_id;

  if v_id is null then
    select id into strict v_id from public.documentos_servicio
    where id = p_id and creado_por = auth.uid() and visita_id = p_visita and tipo = p_tipo
      and receptor = btrim(p_receptor) and documento is not distinct from nullif(btrim(p_documento), '')
      and detalle = btrim(p_detalle) and subtotal = p_subtotal and impuesto = p_impuesto;
  end if;
  return v_id;
end $function$;
CREATE OR REPLACE FUNCTION public.programar_mantenimiento_vehiculo(vehiculo uuid, visita uuid, detalle text, siguiente_km integer, siguiente_fecha date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  ficha public.vehiculos;
  origen public.visitas;
  registro uuid;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Operación no autorizada';
  end if;

  if visita is not null then
    select v.* into origen from public.visitas v
      where v.id = visita and v.vehiculo_id = vehiculo and v.estado = 'entregado' for update;
    if not found then raise exception 'Visita entregada no disponible'; end if;
  end if;

  select v.* into ficha from public.vehiculos v where v.id = vehiculo for update;
  if not found then raise exception 'Vehículo no disponible'; end if;

  if visita is null and exists (
    select 1 from public.visitas v where v.vehiculo_id = vehiculo and v.estado = 'entregado'
  ) then
    raise exception 'Selecciona una visita entregada';
  end if;

  if (siguiente_km is not null and siguiente_km <= ficha.kilometraje)
     or (siguiente_fecha is not null and (
       not isfinite(siguiente_fecha) or siguiente_fecha <= (now() at time zone 'America/Lima')::date
     )) then
    raise exception 'El próximo mantenimiento debe ser posterior';
  end if;

  insert into public.mantenimientos (
    visita_id, vehiculo_id, cliente_id, operador_id, descripcion, proximo_km, proxima_fecha
  ) values (
    origen.id, ficha.id, ficha.cliente_id, coalesce(origen.operador_id, auth.uid()),
    trim(detalle), siguiente_km, siguiente_fecha
  ) returning id into registro;
  return registro;
end $function$;
CREATE OR REPLACE FUNCTION privado.normalizar_documento_cliente(valor text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE STRICT
 SET search_path TO ''
AS $function$
  with entrada as (
    select regexp_replace(upper(valor), '^[[:space:]]+|[[:space:]]+$', '', 'g') as texto
  ), partes as (
    select case
        when texto ~ '^D\.?N\.?I\.?' then 8
        when texto ~ '^R\.?U\.?C\.?' then 11
      end as longitud,
      regexp_replace(texto, '^(D\.?N\.?I\.?|R\.?U\.?C\.?)[[:space:]:#-]*', '') as numero
    from entrada
  ), digitos as (
    select longitud, regexp_replace(numero, '[[:space:].-]', '', 'g') as numero
    from partes where numero ~ '^[0-9][-0-9[:space:].]*$'
  )
  select numero from digitos
  where length(numero) in (8, 11) and (longitud is null or length(numero) = longitud);
$function$;
CREATE OR REPLACE FUNCTION public.crear_venta_taller(p_visita uuid, p_items jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_visita public.visitas;
  v_cotizacion public.cotizaciones;
  v_venta uuid;
  v_item jsonb;
  v_posicion bigint;
  v_subtotal numeric;
  v_producto text;
  v_almacen text;
  v_salida record;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;

  select * into strict v_visita from public.visitas where id = p_visita for update;
  select id into v_venta from public.ventas_taller where visita_id = p_visita and anulada is null;
  if found then return v_venta; end if;

  if v_visita.estado not in ('aprobado','en_proceso','listo','entregado') then
    raise exception 'La cotización requiere aprobación' using errcode = '22023';
  end if;
  select * into strict v_cotizacion from public.cotizaciones where visita_id = p_visita for share;
  if v_cotizacion.rechazada is not null then
    raise exception 'La cotización fue rechazada' using errcode = '22023';
  end if;
  if v_cotizacion.subtotal <= 0 then
    raise exception 'La cotización requiere un importe positivo' using errcode = '22023';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Detalle de venta inválido' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) not between 1 and 20 then
    raise exception 'Registra entre 1 y 20 líneas' using errcode = '22023';
  end if;

  insert into public.ventas_taller (cotizacion_id, visita_id, cliente, documento, placa, subtotal, igv, registrada_por)
  select v_cotizacion.id, p_visita, c.nombre, c.documento, v.placa, v_cotizacion.subtotal, v_cotizacion.igv, auth.uid()
  from public.vehiculos v join public.clientes c on c.id = v.cliente_id
  where v.id = v_visita.vehiculo_id and c.id = v_visita.cliente_id
  returning id into strict v_venta;

  for v_item, v_posicion in select value, ordinality from jsonb_array_elements(p_items) with ordinality loop
    if coalesce(v_item->>'tipo', '') not in ('servicio','repuesto')
      or coalesce(length(btrim(v_item->>'descripcion')), 0) not between 2 and 1000
      or coalesce(v_item->>'cantidad', '') !~ '^[0-9]{1,5}(\.[0-9]{1,3})?$'
      or coalesce(v_item->>'precio', '') !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$' then
      raise exception 'Detalle de venta inválido' using errcode = '22023';
    end if;
    if (v_item->>'cantidad')::numeric <= 0 then
      raise exception 'Cantidad de venta inválida' using errcode = '22023';
    end if;

    v_producto := nullif(v_item->>'producto_id', '');
    v_almacen := nullif(v_item->>'almacen', '');
    if (v_producto is null) <> (v_almacen is null)
      or coalesce(jsonb_typeof(v_item->'producto_id'), 'null') not in ('string','null')
      or coalesce(jsonb_typeof(v_item->'almacen'), 'null') not in ('string','null')
      or (v_producto is not null and (v_item->>'tipo' <> 'repuesto'
        or length(v_producto) > 150 or length(v_almacen) > 150)) then
      raise exception 'El repuesto requiere producto y almacén válidos' using errcode = '22023';
    end if;
    if v_producto is not null and not exists (
      select 1 from public.productos where legacy_id = v_producto
    ) then
      raise exception 'Repuesto almacenable no disponible' using errcode = '22023';
    end if;

    insert into public.ventas_taller_items (venta_id, orden, tipo, descripcion, cantidad, precio_unitario, producto_id, almacen)
    values (v_venta, v_posicion::int, v_item->>'tipo', btrim(v_item->>'descripcion'),
      (v_item->>'cantidad')::numeric, (v_item->>'precio')::numeric, v_producto, v_almacen);
  end loop;

  select sum(subtotal) into v_subtotal from public.ventas_taller_items where venta_id = v_venta;
  if v_subtotal <> v_cotizacion.subtotal then
    raise exception 'El detalle debe sumar el subtotal aprobado' using errcode = '22023';
  end if;

  for v_salida in
    select producto_id, almacen, sum(cantidad) as cantidad
    from public.ventas_taller_items where venta_id = v_venta and producto_id is not null
    group by producto_id, almacen
    order by producto_id collate "C", almacen collate "C"
  loop
    perform privado.mover_stock_erp(v_salida.producto_id, v_salida.almacen, -v_salida.cantidad, 'venta', v_venta);
  end loop;

  return v_venta;
end $function$;
CREATE OR REPLACE FUNCTION public.registrar_cobro_taller(p_id uuid, p_venta uuid, p_importe numeric, p_medio text, p_referencia text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_total numeric;
  v_pagado numeric;
  v_cobro public.ventas_taller_cobros;
  v_referencia text := nullif(btrim(p_referencia), '');
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;

  if p_id is null or p_importe is null or p_importe <= 0 or scale(p_importe) > 2
    or coalesce(p_medio, '') not in ('efectivo','tarjeta','transferencia','billetera')
    or length(v_referencia) > 100 then
    raise exception 'Cobro inválido' using errcode = '22023';
  end if;

  select total into strict v_total from public.ventas_taller where id = p_venta for update;
  select * into v_cobro from public.ventas_taller_cobros where id = p_id;
  if found then
    if v_cobro.venta_id = p_venta and v_cobro.importe = p_importe and v_cobro.medio = p_medio
      and v_cobro.registrado_por = auth.uid()
      and v_cobro.referencia is not distinct from v_referencia then
      return p_id;
    end if;
    raise exception 'El identificador ya corresponde a otro cobro' using errcode = '22023';
  end if;

  select coalesce(sum(importe), 0) into v_pagado from public.ventas_taller_cobros where venta_id = p_venta;
  if p_importe > v_total - v_pagado then
    raise exception 'El cobro excede el saldo' using errcode = '22023';
  end if;
  insert into public.ventas_taller_cobros (id, venta_id, importe, medio, referencia, registrado_por)
  values (p_id, p_venta, p_importe, p_medio, v_referencia, auth.uid());
  return p_id;
end $function$;
CREATE OR REPLACE FUNCTION privado.almacenes_stock_erp()
 RETURNS TABLE(id text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with almacenes as (
    select almacen_legacy_id as id from public.existencias where length(btrim(almacen_legacy_id)) > 0
    union
    select almacen from public.stock_operativo_saldos
  )
  select id from almacenes
  union all
  select 'principal'::text where not exists (select 1 from almacenes);
$function$;
CREATE OR REPLACE FUNCTION public.indicadores_ventas_taller()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  v_mes timestamp := date_trunc('month', now() at time zone 'America/Lima');
  v_desde timestamptz := v_mes at time zone 'America/Lima';
  v_hasta timestamptz := (v_mes + interval '1 month') at time zone 'America/Lima';
  v_anterior timestamptz := (v_mes - interval '1 month') at time zone 'America/Lima';
  v_anio timestamptz := date_trunc('year', v_mes) at time zone 'America/Lima';
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','vendedor','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return (select jsonb_build_object(
    'ventas_mes', coalesce(sum(v.total) filter (where v.registrada >= v_desde and v.registrada < v_hasta), 0)
      - coalesce(sum(v.total) filter (where v.anulada >= v_desde and v.anulada < v_hasta), 0),
    'ventas_mes_anterior', coalesce(sum(v.total) filter (where v.registrada >= v_anterior and v.registrada < v_desde), 0)
      - coalesce(sum(v.total) filter (where v.anulada >= v_anterior and v.anulada < v_desde), 0),
    'ventas_anio', coalesce(sum(v.total) filter (where v.registrada >= v_anio and v.registrada < v_hasta), 0)
      - coalesce(sum(v.total) filter (where v.anulada >= v_anio and v.anulada < v_hasta), 0),
    'cobros_mes', (select coalesce(sum(importe), 0) from public.ventas_taller_cobros where registrado >= v_desde and registrado < v_hasta)
      - (select coalesce(sum(importe), 0) from public.devoluciones_mostrador where registrada >= v_desde and registrada < v_hasta),
    'saldo_pendiente', coalesce(sum(v.total) filter (where v.anulada is null), 0)
      - (select coalesce(sum(c.importe), 0) from public.ventas_taller_cobros c
        join public.ventas_taller s on s.id = c.venta_id where s.anulada is null)
  ) from public.ventas_taller v);
end $function$;
CREATE OR REPLACE FUNCTION privado.buscar_stock_erp(p_termino text, p_solo_vendible boolean)
 RETURNS TABLE(producto_id text, nombre text, unidad text, almacen text, existencia numeric, precio numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with productos as (
    select p.legacy_id, p.nombre, p.unidad, round(p.precio_minorista, 2) as precio from public.productos p
    where (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
      and p.activo and p.tipo = 'almacenable' and length(btrim(p.nombre)) > 0
      and (not p_solo_vendible or round(p.precio_minorista, 2) between 0.01 and 999999.99)
      and coalesce(length(p_termino), 0) <= 80
      and (coalesce(btrim(p_termino), '') = ''
        or strpos(lower(p.legacy_id), lower(btrim(p_termino))) > 0
        or strpos(lower(p.nombre), lower(btrim(p_termino))) > 0
        or strpos(lower(p.marca), lower(btrim(p_termino))) > 0)
    order by (p.legacy_id = btrim(p_termino)) desc nulls last, p.nombre, p.legacy_id
    limit case when p_solo_vendible then null else 30 end
  )
  select p.legacy_id, p.nombre, p.unidad, a.id, saldo.existencia, p.precio
  from productos p cross join privado.almacenes_stock_erp() a
  left join public.stock_operativo_saldos s on s.producto_id = p.legacy_id and s.almacen = a.id
  cross join lateral (
    select coalesce((select sum(e.fisico) from public.existencias e
      where e.producto_legacy_id = p.legacy_id and e.almacen_legacy_id = a.id), 0)
      + coalesce(s.ajuste_neto, 0) as existencia
  ) saldo
  where not p_solo_vendible or saldo.existencia >= 0.001
  order by (p.legacy_id = btrim(p_termino)) desc nulls last, p.nombre, p.legacy_id, a.id
  limit case when p_solo_vendible then 40 else null end;
$function$;
CREATE OR REPLACE FUNCTION privado.mover_stock_erp(p_producto text, p_almacen text, p_delta numeric, p_tipo text, p_referencia uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  saldo_apertura numeric;
  ajuste_nuevo numeric;
  id_movimiento uuid;
begin
  if p_referencia is null or auth.uid() is null or p_delta is null or p_delta = 0
    or abs(p_delta) > 9999999999.9999 or scale(p_delta) > 4
    or coalesce(p_tipo, '') not in ('compra', 'venta', 'devolucion', 'ajuste')
    or (p_tipo = 'venta' and p_delta >= 0)
    or (p_tipo in ('compra', 'devolucion') and p_delta <= 0) then
    raise exception 'Movimiento de stock inválido' using errcode = '22023';
  end if;

  -- The legacy importer takes this same advisory lock in exclusive mode.
  perform pg_advisory_xact_lock_shared(202611300002);
  perform legacy_id from public.productos
  where legacy_id = p_producto and (p_tipo = 'devolucion' or (activo and tipo = 'almacenable')) for no key update;
  if not found then
    raise exception 'Repuesto almacenable no disponible' using errcode = '22023';
  end if;
  if not exists (select 1 from privado.almacenes_stock_erp() a where a.id = p_almacen) then
    raise exception 'Almacén no disponible' using errcode = '22023';
  end if;

  select coalesce(sum(fisico), 0) into saldo_apertura from public.existencias
  where producto_legacy_id = p_producto and almacen_legacy_id = p_almacen;

  insert into public.stock_operativo_saldos as s (producto_id, almacen, ajuste_neto)
  values (p_producto, p_almacen, p_delta)
  on conflict (producto_id, almacen) do update set ajuste_neto = s.ajuste_neto + excluded.ajuste_neto
  returning ajuste_neto into ajuste_nuevo;

  if p_delta < 0 and saldo_apertura + ajuste_nuevo < 0 then
    raise exception 'Stock insuficiente' using errcode = '22023';
  end if;

  insert into public.movimientos_stock_erp (producto_id, almacen, variacion, tipo, referencia, registrado_por)
  values (p_producto, p_almacen, p_delta, p_tipo, p_referencia, auth.uid())
  returning id into id_movimiento;
  return id_movimiento;
end $function$;
CREATE OR REPLACE FUNCTION public.almacenes_stock_erp()
 RETURNS TABLE(id text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select a.id from privado.almacenes_stock_erp() a
  where (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
  order by a.id;
$function$;
CREATE OR REPLACE FUNCTION public.ajustar_stock_erp(p_id uuid, p_producto text, p_almacen text, p_delta numeric)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare existente public.movimientos_stock_erp;
begin
  if (select privado.rol_sistema()) is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null then raise exception 'Movimiento de stock inválido' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ajuste-stock:' || p_id::text, 0));
  select * into existente from public.movimientos_stock_erp where tipo = 'ajuste' and referencia = p_id;
  if found then
    if existente.producto_id = p_producto and existente.almacen = p_almacen
      and existente.variacion = p_delta and existente.registrado_por = auth.uid() then
      return existente.id;
    end if;
    raise exception 'La referencia corresponde a otro ajuste' using errcode = '22023';
  end if;
  return privado.mover_stock_erp(p_producto, p_almacen, p_delta, 'ajuste', p_id);
end $function$;
CREATE OR REPLACE FUNCTION public.buscar_stock_erp(p_termino text)
 RETURNS TABLE(producto_id text, nombre text, unidad text, almacen text, existencia numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select producto_id, nombre, unidad, almacen, existencia
  from privado.buscar_stock_erp(p_termino, false);
$function$;
CREATE OR REPLACE FUNCTION public.kardex_stock_erp(p_termino text, p_almacen text, p_pagina integer)
 RETURNS TABLE(id uuid, producto text, unidad text, almacen text, variacion numeric, tipo text, referencia uuid, registrado timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select m.id, p.nombre, p.unidad, m.almacen, m.variacion, m.tipo, m.referencia, m.registrado
  from public.movimientos_stock_erp m join public.productos p on p.legacy_id = m.producto_id
  where (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
    and (coalesce(p_almacen, '') = '' or m.almacen = p_almacen)
    and coalesce(length(p_termino), 0) <= 80
    and (coalesce(btrim(p_termino), '') = ''
      or strpos(lower(p.nombre), lower(btrim(p_termino))) > 0
      or strpos(lower(p.legacy_id), lower(btrim(p_termino))) > 0
      or m.referencia::text = btrim(p_termino))
  order by m.registrado desc, m.id desc limit 26 offset ((greatest(1, least(coalesce(p_pagina, 1), 1000)) - 1) * 25);
$function$;
CREATE OR REPLACE FUNCTION public.crear_proveedor_erp(p_id uuid, p_nombre text, p_ruc text, p_contacto text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_nombre text := btrim(p_nombre);
  v_ruc text := nullif(btrim(p_ruc),'');
  v_contacto text := nullif(btrim(p_contacto),'');
begin
  if coalesce(privado.rol_sistema(),'') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or coalesce(length(v_nombre),0) not between 2 and 120
     or (v_ruc is not null and v_ruc !~ '^[0-9]{11}$') or length(v_contacto) > 120 then
    raise exception 'Proveedor inválido' using errcode = '22023';
  end if;
  insert into public.proveedores_erp(id,nombre,ruc,contacto,creado_por)
  values(p_id,v_nombre,v_ruc,v_contacto,auth.uid()) on conflict(id) do nothing;
  if not found and not exists (
    select 1 from public.proveedores_erp p where p.id = p_id and p.creado_por = auth.uid()
      and p.nombre = v_nombre and p.ruc is not distinct from v_ruc and p.contacto is not distinct from v_contacto
  ) then
    raise exception 'La solicitud ya se usó para otro proveedor' using errcode = '22023';
  end if;
  return p_id;
end $function$;
CREATE OR REPLACE FUNCTION public.crear_compra_erp(p_id uuid, p_proveedor uuid, p_lineas jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_proveedor text;
  v_linea jsonb;
  v_posicion bigint;
  v_producto text;
  v_nombre text;
  v_almacen text;
  v_total numeric;
  v_existente boolean;
begin
  if coalesce(privado.rol_sistema(),'') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or p_proveedor is null or jsonb_typeof(p_lineas) is distinct from 'array' then
    raise exception 'Orden inválida' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lineas) not between 1 and 20 then
    raise exception 'Registra entre una y veinte líneas' using errcode = '22023';
  end if;
  select nombre into v_proveedor from public.proveedores_erp where id = p_proveedor;
  if not found then
    raise exception 'Proveedor no encontrado' using errcode = '22023';
  end if;

  insert into public.compras_erp(id,proveedor_id,proveedor_nombre,creada_por)
  values(p_id,p_proveedor,v_proveedor,auth.uid()) on conflict(id) do nothing;
  v_existente := not found;
  if v_existente and not exists (
    select 1 from public.compras_erp c where c.id = p_id and c.proveedor_id = p_proveedor and c.creada_por = auth.uid()
      and (select count(*) from public.lineas_compra_erp l where l.compra_id = p_id) = jsonb_array_length(p_lineas)
  ) then
    raise exception 'La solicitud ya se usó para otra orden' using errcode = '22023';
  end if;

  for v_linea,v_posicion in select value,ordinality from jsonb_array_elements(p_lineas) with ordinality loop
    v_producto := v_linea->>'producto';
    v_almacen := v_linea->>'almacen';
    if coalesce(length(v_producto),0) = 0 or coalesce(length(v_almacen),0) = 0
      or coalesce(v_linea->>'cantidad','') !~ '^[0-9]{1,5}(\.[0-9]{1,3})?$'
      or coalesce(v_linea->>'costo','') !~ '^[0-9]{1,8}(\.[0-9]{1,2})?$' then
      raise exception 'Línea de compra inválida' using errcode = '22023';
    end if;
    if (v_linea->>'cantidad')::numeric <= 0 or (v_linea->>'costo')::numeric <= 0 then
      raise exception 'Cantidad y costo deben ser positivos' using errcode = '22023';
    end if;
    if v_existente then
      if not exists (
        select 1 from public.lineas_compra_erp l where l.compra_id = p_id and l.orden = v_posicion
          and l.producto = v_producto and l.almacen = v_almacen
          and l.cantidad = (v_linea->>'cantidad')::numeric and l.costo_unitario = (v_linea->>'costo')::numeric
      ) then
        raise exception 'La solicitud ya se usó para otra orden' using errcode = '22023';
      end if;
    else
      select p.nombre into v_nombre from public.productos p where p.legacy_id = v_producto and p.activo and p.tipo = 'almacenable';
      if not found or not exists (select 1 from public.almacenes_stock_erp() a where a.id = v_almacen) then
        raise exception 'Producto o almacén no disponible' using errcode = '22023';
      end if;
      insert into public.lineas_compra_erp(compra_id,orden,producto,producto_nombre,almacen,cantidad,costo_unitario)
      values(p_id,v_posicion::int,v_producto,v_nombre,v_almacen,(v_linea->>'cantidad')::numeric,(v_linea->>'costo')::numeric);
    end if;
  end loop;

  if not v_existente then
    select sum(subtotal) into v_total from public.lineas_compra_erp where compra_id = p_id;
    if v_total <= 0 then
      raise exception 'El importe de la orden debe ser positivo' using errcode = '22023';
    end if;
    update public.compras_erp set total = v_total where id = p_id;
  end if;
  return p_id;
end $function$;
CREATE OR REPLACE FUNCTION public.pagar_compra_erp(p_id uuid, p_compra uuid, p_importe numeric, p_medio text, p_referencia text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_compra public.compras_erp;
  v_pago public.pagos_proveedor_erp;
  v_saldo numeric;
  v_referencia text := nullif(btrim(p_referencia),'');
begin
  if coalesce(privado.rol_sistema(),'') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or p_importe is null or p_importe <= 0 or p_importe > 999999999999.99 or scale(p_importe) > 2
    or coalesce(p_medio,'') not in ('efectivo','tarjeta','transferencia','billetera') or length(v_referencia) > 100 then
    raise exception 'Pago inválido' using errcode = '22023';
  end if;

  select * into v_compra from public.compras_erp where id = p_compra for update;
  if not found or v_compra.recibida_en is null then
    raise exception 'La orden debe estar recibida' using errcode = '22023';
  end if;
  select * into v_pago from public.pagos_proveedor_erp where id = p_id;
  if found then
    if v_pago.compra_id = p_compra and v_pago.importe = p_importe and v_pago.medio = p_medio
      and v_pago.referencia is not distinct from v_referencia and v_pago.registrado_por = auth.uid() then
      return p_id;
    end if;
    raise exception 'La solicitud ya se usó para otro pago' using errcode = '22023';
  end if;

  select v_compra.total - coalesce(sum(importe),0) into v_saldo
    from public.pagos_proveedor_erp where compra_id = p_compra;
  if p_importe > v_saldo then
    raise exception 'El pago excede el saldo' using errcode = '22023';
  end if;
  insert into public.pagos_proveedor_erp(id,compra_id,importe,medio,referencia,registrado_por)
  values(p_id,p_compra,p_importe,p_medio,v_referencia,auth.uid());
  return p_id;
end $function$;
CREATE OR REPLACE FUNCTION privado.bloquear_caja(p_operador uuid)
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  select pg_advisory_xact_lock(hashtextextended('sefting.caja:' || p_operador::text, 0));
$function$;
CREATE OR REPLACE FUNCTION privado.asignar_turno_a_cobro()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform privado.bloquear_caja(new.registrado_por);
  select id into new.turno_caja_id from public.caja_turnos
  where operador_id = new.registrado_por and cerrada is null;
  return new;
end $function$;
CREATE OR REPLACE FUNCTION public.recibir_compra_erp(p_compra uuid, p_referencia text, p_vence date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_compra public.compras_erp;
  v_linea public.lineas_compra_erp;
  v_referencia text := nullif(upper(btrim(p_referencia)),'');
begin
  if coalesce(privado.rol_sistema(),'') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_referencia) > 100 or (p_vence is not null and not isfinite(p_vence)) then
    raise exception 'Referencia o vencimiento inválido' using errcode = '22023';
  end if;
  select * into v_compra from public.compras_erp where id = p_compra for update;
  if not found then
    raise exception 'Orden no encontrada' using errcode = '22023';
  end if;
  if v_compra.anulada is not null then
    raise exception 'La orden está anulada' using errcode = '22023';
  end if;
  if v_compra.recibida_en is not null then
    if v_compra.referencia_proveedor is distinct from v_referencia or v_compra.vence is distinct from p_vence then
      raise exception 'La orden ya se recibió con otros datos' using errcode = '22023';
    end if;
    return p_compra;
  end if;
  update public.compras_erp set recibida_en = now(), recibida_por = auth.uid(),
    referencia_proveedor = v_referencia, vence = p_vence where id = p_compra;
  for v_linea in select * from public.lineas_compra_erp where compra_id = p_compra order by producto collate "C", almacen collate "C", orden loop
    perform privado.mover_stock_erp(v_linea.producto,v_linea.almacen,v_linea.cantidad,'compra',p_compra);
  end loop;
  return p_compra;
end $function$;
CREATE OR REPLACE FUNCTION public.abrir_turno_caja(p_id uuid, p_apertura numeric)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_operador uuid := auth.uid();
  v_resultado public.caja_turnos;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or p_apertura is null or p_apertura not between 0 and 9999999999.99 or scale(p_apertura) > 2 then
    raise exception 'Efectivo de apertura inválido' using errcode = '22023';
  end if;

  perform privado.bloquear_caja(v_operador);
  select * into v_resultado from public.caja_turnos where id = p_id;
  if found then
    if v_resultado.operador_id = v_operador and v_resultado.apertura = p_apertura then
      return p_id;
    end if;
    raise exception 'Identificador de apertura ya utilizado' using errcode = '22023';
  end if;
  if exists (select 1 from public.caja_turnos where operador_id = v_operador and cerrada is null) then
    raise exception 'Ya tienes un turno abierto' using errcode = '22023';
  end if;
  insert into public.caja_turnos (id, operador_id, apertura) values (p_id, v_operador, p_apertura);
  return p_id;
end $function$;
CREATE OR REPLACE FUNCTION public.registrar_movimiento_caja(p_id uuid, p_turno uuid, p_tipo text, p_importe numeric, p_concepto text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_turno public.caja_turnos;
  v_movimiento public.caja_movimientos;
  v_concepto text := btrim(coalesce(p_concepto, ''));
  v_esperado numeric;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or coalesce(p_tipo, '') not in ('ingreso','retiro')
    or p_importe is null or p_importe not between 0.01 and 9999999999.99 or scale(p_importe) > 2
    or length(v_concepto) not between 3 and 200 then
    raise exception 'Movimiento de efectivo inválido' using errcode = '22023';
  end if;

  perform privado.bloquear_caja(auth.uid());
  select * into v_turno from public.caja_turnos where id = p_turno and operador_id = auth.uid();
  if not found then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_movimiento from public.caja_movimientos where id = p_id;
  if found then
    if v_movimiento.turno_id = p_turno and v_movimiento.tipo = p_tipo
      and v_movimiento.importe = p_importe and v_movimiento.concepto = v_concepto then
      return p_id;
    end if;
    raise exception 'Identificador de movimiento ya utilizado' using errcode = '22023';
  end if;
  if v_turno.cerrada is not null then
    raise exception 'El turno ya está cerrado' using errcode = '22023';
  end if;
  if p_tipo = 'retiro' then
    select efectivo_esperado into strict v_esperado from public.resumen_turnos_caja where id = p_turno;
    if p_importe > v_esperado then
      raise exception 'El retiro excede el efectivo esperado' using errcode = '22023';
    end if;
  end if;
  insert into public.caja_movimientos (id, turno_id, tipo, importe, concepto, registrado_por)
  values (p_id, p_turno, p_tipo, p_importe, v_concepto, auth.uid());
  return p_id;
end $function$;
CREATE OR REPLACE FUNCTION public.buscar_productos_mostrador(p_termino text)
 RETURNS TABLE(producto_id text, nombre text, unidad text, almacen text, existencia numeric, precio numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select s.producto_id, s.nombre, s.unidad, s.almacen, s.existencia, s.precio
  from privado.buscar_stock_erp(p_termino, true) s
  where (select privado.rol_sistema()) in ('admin','vendedor');
$function$;
CREATE OR REPLACE FUNCTION public.cerrar_turno_caja(p_turno uuid, p_efectivo_contado numeric)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rol text := coalesce(privado.rol_sistema(), '');
  v_operador uuid;
  v_turno public.caja_turnos;
  v_esperado numeric;
begin
  if v_rol not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_efectivo_contado is null or p_efectivo_contado not between 0 and 9999999999.99 or scale(p_efectivo_contado) > 2 then
    raise exception 'Efectivo contado inválido' using errcode = '22023';
  end if;

  select operador_id into v_operador from public.caja_turnos
  where id = p_turno and (v_rol = 'admin' or operador_id = auth.uid());
  if not found then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  perform privado.bloquear_caja(v_operador);
  select * into strict v_turno from public.caja_turnos where id = p_turno;
  if v_turno.cerrada is not null then
    if v_turno.efectivo_contado = p_efectivo_contado then return p_turno; end if;
    raise exception 'El turno ya está cerrado' using errcode = '22023';
  end if;

  select efectivo_esperado into strict v_esperado from public.resumen_turnos_caja where id = p_turno;
  update public.caja_turnos
  set cerrada = clock_timestamp(), cerrada_por = auth.uid(),
    efectivo_esperado_cierre = v_esperado, efectivo_contado = p_efectivo_contado
  where id = p_turno;
  return p_turno;
end $function$;
CREATE OR REPLACE FUNCTION privado.impedir_cobro_venta_anulada()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if exists(select 1 from public.ventas_taller where id = new.venta_id and anulada is not null) then
    raise exception 'La venta está anulada' using errcode = '22023';
  end if;
  return new;
end $function$;
CREATE OR REPLACE FUNCTION public.crear_venta_mostrador(p_id uuid, p_cliente uuid, p_items jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_venta public.ventas_taller;
  v_cliente public.clientes;
  v_item jsonb;
  v_producto public.productos;
  v_lineas jsonb := '[]'::jsonb;
  v_precio numeric;
  v_cantidad numeric;
  v_total_linea numeric;
  v_subtotal numeric := 0;
  v_total numeric := 0;
  v_posicion int := 0;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Venta inválida' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) not between 1 and 20 then
    raise exception 'Registra entre 1 y 20 líneas' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('venta-mostrador:' || p_id::text, 0));
  select * into v_venta from public.ventas_taller where id = p_id;
  if found then
    if v_venta.registrada_por = auth.uid() and v_venta.cliente_mostrador_id is not distinct from p_cliente
      and v_venta.solicitud_mostrador = p_items then return v_venta.id; end if;
    raise exception 'El identificador ya corresponde a otra venta' using errcode = '22023';
  end if;

  if p_cliente is not null then
    select * into v_cliente from public.clientes where id = p_cliente and activo;
    if not found then raise exception 'Cliente no disponible' using errcode = '22023'; end if;
  end if;

  for v_item in select value from jsonb_array_elements(p_items)
    order by (value->>'producto') collate "C", (value->>'almacen') collate "C" loop
    if coalesce(length(v_item->>'producto'), 0) not between 1 and 150
      or coalesce(length(v_item->>'almacen'), 0) not between 1 and 150
      or coalesce(v_item->>'cantidad', '') !~ '^[0-9]{1,3}(\.[0-9]{1,3})?$'
      or coalesce(v_item->>'precio', '') !~ '^[0-9]{1,6}(\.[0-9]{1,2})?$' then
      raise exception 'Producto, almacén o cantidad inválidos' using errcode = '22023';
    end if;
    v_cantidad := (v_item->>'cantidad')::numeric;
    if v_cantidad <= 0 then raise exception 'Cantidad inválida' using errcode = '22023'; end if;
    perform privado.mover_stock_erp(v_item->>'producto', v_item->>'almacen', -v_cantidad, 'venta', p_id);
    select * into v_producto from public.productos
    where legacy_id = v_item->>'producto' and activo and tipo = 'almacenable';
    v_precio := round(v_producto.precio_minorista, 2);
    if v_precio is null or v_precio not between 0.01 and 999999.99
      or v_precio <> (v_item->>'precio')::numeric then
      raise exception 'El producto no está disponible con el precio mostrado' using errcode = '22023';
    end if;
    v_total_linea := round(v_cantidad * v_precio, 2);
    if v_total_linea <= 0 then raise exception 'La línea debe tener un importe positivo' using errcode = '22023'; end if;
    v_total := v_total + v_total_linea;
    v_subtotal := v_subtotal + round(v_total_linea / 1.18, 2);
    v_lineas := v_lineas || jsonb_build_array(jsonb_build_object(
      'producto', v_producto.legacy_id, 'almacen', v_item->>'almacen',
      'nombre', left(btrim(v_producto.nombre), 1000), 'cantidad', v_cantidad, 'precio', v_precio
    ));
  end loop;

  if v_total > 9999999999.99 then raise exception 'Importe total fuera de rango' using errcode = '22023'; end if;
  insert into public.ventas_taller (id, cliente, documento, subtotal, igv, registrada_por, cliente_mostrador_id, solicitud_mostrador)
  values (p_id, coalesce(v_cliente.nombre, 'Cliente de mostrador'), v_cliente.documento,
    v_subtotal, v_total - v_subtotal, auth.uid(), p_cliente, p_items);
  for v_item in select value from jsonb_array_elements(v_lineas) loop
    v_posicion := v_posicion + 1;
    v_cantidad := (v_item->>'cantidad')::numeric;
    v_precio := (v_item->>'precio')::numeric;
    insert into public.ventas_taller_items (
      venta_id, orden, tipo, descripcion, cantidad, precio_unitario, producto_id, almacen, precio_con_igv
    ) values (
      p_id, v_posicion, 'repuesto', v_item->>'nombre', v_cantidad, round(v_precio / 1.18, 2),
      v_item->>'producto', v_item->>'almacen', v_precio
    );
  end loop;
  return p_id;
end $function$;
CREATE OR REPLACE FUNCTION privado.aplicar_pago_proveedor_caja()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_turno uuid;
  v_orden bigint;
begin
  if new.medio <> 'efectivo' then return new; end if;

  perform privado.bloquear_caja(new.registrado_por);
  select id into v_turno from public.caja_turnos
  where operador_id = new.registrado_por and cerrada is null;
  if not found then return new; end if;

  select numero into strict v_orden from public.compras_erp where id = new.compra_id;
  new.movimiento_caja_id := public.registrar_movimiento_caja(
    gen_random_uuid(), v_turno, 'retiro', new.importe, 'Pago a proveedor OC-' || v_orden
  );
  return new;
end $function$;
CREATE OR REPLACE FUNCTION public.registrar_estado_cpe(p_id uuid, p_estado text, p_codigo text, p_pdf text, p_xml text, p_cdr text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if coalesce(p_estado, '') not in ('pendiente','incierto','aceptado','rechazado')
    or (p_estado = 'aceptado' and p_codigo is distinct from '0') then
    raise exception 'Estado fiscal inválido' using errcode = '22023';
  end if;
  update public.cpe_ventas_erp set estado = p_estado, codigo = left(p_codigo, 24),
    pdf = case when p_estado = 'aceptado' then left(p_pdf, 2048) end,
    xml = case when p_estado = 'aceptado' then left(p_xml, 2048) end,
    cdr = case when p_estado = 'aceptado' then left(p_cdr, 2048) end,
    actualizada = now()
  where id = p_id and estado in ('enviando','pendiente','incierto');
  return found;
end $function$;
CREATE OR REPLACE FUNCTION public.preparar_cpe_venta(p_venta uuid, p_ambiente text, p_tipo text, p_serie text, p_primer_numero integer, p_receptor text, p_documento text, p_direccion text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_venta public.ventas_taller;
  v_existente public.cpe_ventas_erp;
  v_numero int;
  v_id uuid;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into strict v_venta from public.ventas_taller where id = p_venta for update;
  if v_venta.anulada is not null or coalesce((
    select sum(importe) from public.ventas_taller_cobros where venta_id = p_venta
  ), 0) <> v_venta.total then
    raise exception 'La venta debe estar vigente y pagada por completo' using errcode = '22023';
  end if;
  select * into v_existente from public.cpe_ventas_erp where venta_id = p_venta;
  if found then
    if v_existente.ambiente = p_ambiente and v_existente.tipo = p_tipo and v_existente.serie = p_serie
      and v_existente.receptor = btrim(p_receptor) and v_existente.documento = btrim(p_documento)
      and v_existente.direccion = btrim(p_direccion) then return v_existente.id; end if;
    raise exception 'Ya existe un comprobante reservado para esta venta' using errcode = '22023';
  end if;
  insert into public.series_cpe_erp (ambiente, serie, siguiente)
  values (p_ambiente, p_serie, p_primer_numero) on conflict do nothing;
  update public.series_cpe_erp set siguiente = siguiente + 1
  where ambiente = p_ambiente and serie = p_serie and siguiente <= 99999999
  returning siguiente - 1 into strict v_numero;
  insert into public.cpe_ventas_erp
    (venta_id, ambiente, tipo, serie, numero, receptor, documento, direccion, fecha_emision, creado_por)
  values
    (p_venta, p_ambiente, p_tipo, p_serie, v_numero, btrim(p_receptor), btrim(p_documento),
     btrim(p_direccion), (now() at time zone 'America/Lima')::date, auth.uid())
  returning id into v_id;
  return v_id;
end $function$;
CREATE OR REPLACE FUNCTION public.anular_venta_mostrador(p_venta uuid, p_motivo text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_venta public.ventas_taller;
  v_linea record;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(length(btrim(p_motivo)), 0) not between 3 and 240 then
    raise exception 'Motivo de anulación inválido' using errcode = '22023';
  end if;
  select * into strict v_venta from public.ventas_taller where id = p_venta for update;
  if v_venta.anulada is not null then return; end if;
  if exists(select 1 from public.ventas_taller_cobros where venta_id = p_venta) then
    raise exception 'La venta tiene cobros registrados' using errcode = '22023';
  end if;
  for v_linea in select producto_id, almacen, sum(cantidad) as cantidad
    from public.ventas_taller_items where venta_id = p_venta and producto_id is not null
    group by producto_id, almacen order by producto_id collate "C", almacen collate "C" loop
    perform privado.mover_stock_erp(v_linea.producto_id, v_linea.almacen, v_linea.cantidad, 'devolucion', p_venta);
  end loop;
  update public.ventas_taller set anulada = now(), anulada_por = auth.uid(), motivo_anulacion = btrim(p_motivo)
  where id = p_venta;
end $function$;
CREATE OR REPLACE FUNCTION public.devolver_venta_mostrador(p_venta uuid, p_motivo text, p_referencias jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_venta public.ventas_taller;
  v_devolucion public.devoluciones_mostrador;
  v_detalle record;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_fecha timestamptz;
  v_total numeric;
  v_efectivo numeric;
  v_cobros bigint;
  v_turno uuid;
  v_movimiento uuid;
  v_referencias jsonb;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 or jsonb_typeof(p_referencias) is distinct from 'object' then
    raise exception 'Motivo o referencias de devolución inválidos' using errcode = '22023';
  end if;

  select * into strict v_venta from public.ventas_taller where id = p_venta for update;

  select count(*), coalesce(sum(importe), 0), coalesce(sum(importe) filter (where medio = 'efectivo'), 0)
  into v_cobros, v_total, v_efectivo
  from public.ventas_taller_cobros where venta_id = p_venta;
  if v_cobros = 0 then
    raise exception 'La venta no tiene cobros para devolver' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_object_keys(p_referencias)) <> v_cobros or exists (
    select 1 from public.ventas_taller_cobros c where c.venta_id = p_venta and (
      not (p_referencias ? c.id::text)
      or (c.medio = 'efectivo' and (p_referencias -> c.id::text) is distinct from 'null'::jsonb)
      or (c.medio <> 'efectivo' and (
        jsonb_typeof(p_referencias -> c.id::text) is distinct from 'string'
        or length(btrim(p_referencias ->> c.id::text)) not between 1 and 100
      ))
    )
  ) then
    raise exception 'Revisa los cobros y sus referencias de devolución' using errcode = '22023';
  end if;

  select * into v_devolucion from public.devoluciones_mostrador where venta_id = p_venta;
  if found then
    select jsonb_object_agg(d.cobro_id::text, d.referencia) into v_referencias
    from public.devoluciones_mostrador_cobros d where d.devolucion_id = v_devolucion.id;
    if v_devolucion.registrada_por = auth.uid() and v_devolucion.motivo = v_motivo and v_referencias = (
      select jsonb_object_agg(clave, btrim(valor)) from jsonb_each_text(p_referencias) t(clave, valor)
    ) then
      return v_devolucion.id;
    end if;
    raise exception 'La venta ya tiene una devolución registrada' using errcode = '22023';
  end if;
  if v_venta.anulada is not null then
    raise exception 'La venta está anulada' using errcode = '22023';
  end if;

  if v_efectivo > 0 then
    perform privado.bloquear_caja(auth.uid());
    select id into v_turno from public.caja_turnos where operador_id = auth.uid() and cerrada is null;
    if not found then
      raise exception 'Abre un turno de caja para devolver efectivo' using errcode = '22023';
    end if;
    v_movimiento := public.registrar_movimiento_caja(
      gen_random_uuid(), v_turno, 'retiro', v_efectivo, 'Devolución NV-' || v_venta.numero
    );
  end if;

  v_fecha := clock_timestamp();
  insert into public.devoluciones_mostrador (venta_id, motivo, importe, movimiento_caja_id, registrada, registrada_por)
  values (p_venta, v_motivo, v_total, v_movimiento, v_fecha, auth.uid()) returning * into v_devolucion;
  insert into public.devoluciones_mostrador_cobros (devolucion_id, cobro_id, medio, importe, referencia)
  select v_devolucion.id, c.id, c.medio, c.importe, btrim(p_referencias ->> c.id::text)
  from public.ventas_taller_cobros c where c.venta_id = p_venta;

  for v_detalle in select producto_id, almacen, sum(cantidad) as cantidad
    from public.ventas_taller_items where venta_id = p_venta and producto_id is not null
    group by producto_id, almacen order by producto_id collate "C", almacen collate "C" loop
    perform privado.mover_stock_erp(v_detalle.producto_id, v_detalle.almacen, v_detalle.cantidad, 'devolucion', p_venta);
  end loop;
  update public.ventas_taller set anulada = v_fecha, anulada_por = auth.uid(), motivo_anulacion = v_motivo
  where id = p_venta;
  return v_devolucion.id;
end $function$;
CREATE OR REPLACE FUNCTION privado.proteger_venta_con_cpe()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.anulada is not null and old.anulada is null
    and exists (select 1 from public.cpe_ventas_erp c where c.venta_id = old.id and c.estado <> 'rechazado')
    and not exists (select 1 from public.notas_credito_erp n where n.venta_id = old.id and n.estado = 'aceptado') then
    raise exception 'La venta tiene un comprobante electrónico: emite una nota de crédito antes de anularla' using errcode = '22023';
  end if;
  return new;
end $function$;
CREATE OR REPLACE FUNCTION public.diagnostico_erp()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'clientes', to_regclass('public.clientes') is not null and exists (
      select 1 from pg_catalog.pg_attribute where attrelid = to_regclass('public.clientes')
        and attname = 'documento_normalizado' and not attisdropped
    ),
    'taller', to_regprocedure('public.ingresar_visita(jsonb)') is not null
      and to_regprocedure('public.avanzar_visita(jsonb)') is not null,
    'mantenimiento', to_regprocedure('public.programar_mantenimiento_vehiculo(uuid,uuid,text,integer,date)') is not null,
    'ventas', to_regclass('public.resumen_ventas_taller') is not null
      and to_regprocedure('public.crear_venta_taller(uuid,jsonb)') is not null
      and to_regprocedure('public.registrar_cobro_taller(uuid,uuid,numeric,text,text)') is not null,
    'inventario', to_regclass('public.movimientos_stock_erp') is not null
      and to_regprocedure('public.kardex_stock_erp(text,text,integer)') is not null,
    'repuestos_taller', exists (
      select 1 from pg_catalog.pg_constraint
      where conrelid = to_regclass('public.ventas_taller_items')
        and conname = 'ventas_taller_items_origen_repuesto'
    ),
    'mostrador', to_regprocedure('public.crear_venta_mostrador(uuid,uuid,jsonb)') is not null,
    'devoluciones', to_regprocedure('public.devolver_venta_mostrador(uuid,text,jsonb)') is not null,
    'compras', to_regprocedure('public.recibir_compra_erp(uuid,text,date)') is not null
      and to_regprocedure('public.pagar_compra_erp(uuid,uuid,numeric,text,text)') is not null,
    'caja', to_regclass('public.resumen_turnos_caja') is not null
      and to_regprocedure('public.cerrar_turno_caja(uuid,numeric)') is not null
      and exists (
        select 1 from pg_catalog.pg_attribute where attrelid = to_regclass('public.pagos_proveedor_erp')
          and attname = 'movimiento_caja_id' and not attisdropped
      ),
    'reportes', to_regclass('public.resultados_mensuales') is not null
      and to_regprocedure('public.indicadores_ventas_taller()') is not null,
    'documentos_internos', to_regclass('public.documentos_servicio') is not null
      and to_regprocedure('public.registrar_documento_servicio(uuid,uuid,text,text,text,text,numeric,numeric)') is not null,
    'catalogo', to_regprocedure('public.listar_productos_erp(text,text,integer,integer)') is not null
      and to_regprocedure('public.guardar_producto_erp(text,text,text,text,text,text,text,text,text,numeric,numeric,boolean)') is not null,
    'dashboard', to_regprocedure('public.dashboard_erp(text)') is not null,
    'facturacion_electronica', to_regprocedure('public.documento_venta_erp(uuid)') is not null
      and to_regprocedure('public.cpe_por_consultar()') is not null,
    'correcciones', to_regprocedure('public.actualizar_cliente(uuid,text,text,text,boolean)') is not null
      and to_regprocedure('public.editar_compra_erp(uuid,jsonb)') is not null
      and to_regprocedure('public.retirar_sin_trabajo(uuid,text,integer)') is not null,
    'notas_credito', to_regclass('public.notas_credito_erp') is not null
      and to_regprocedure('public.preparar_nota_credito(uuid,text,text,integer,text,text)') is not null
  );
end $function$;
CREATE OR REPLACE FUNCTION public.dashboard_erp(p_vista text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select public.dashboard_erp(p_vista, extract(year from now() at time zone 'America/Lima')::integer);
$function$;
CREATE OR REPLACE FUNCTION public.listar_productos_erp(p_tipo text, p_termino text, p_limite integer, p_desde integer)
 RETURNS TABLE(id text, nombre text, categoria text, marca text, descripcion text, unidad text, tipo text, activo boolean, costo numeric, precio_minorista numeric, sku text, codigo_barras text, total bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rol text := privado.rol_sistema();
  v_termino text := nullif(btrim(p_termino), '');
begin
  if coalesce(v_rol, '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_tipo, '') not in ('almacenable', 'servicio') or length(v_termino) > 80
     or p_limite not between 1 and 100 or p_desde not between 0 and 1000000 then
    raise exception 'Consulta inválida' using errcode = '22023';
  end if;
  return query
    select p.legacy_id, p.nombre, p.categoria, p.marca, p.descripcion, p.unidad, p.tipo, p.activo,
      case when v_rol = 'admin' then p.costo end, p.precio_minorista, p.sku, p.codigo_barras,
      count(*) over ()
    from public.productos p
    where p.tipo = p_tipo
      and (v_termino is null
        or p.nombre ilike '%' || v_termino || '%'
        or p.marca ilike '%' || v_termino || '%'
        or p.categoria ilike '%' || v_termino || '%'
        or p.sku = upper(v_termino)
        or p.codigo_barras = v_termino)
    order by p.activo desc, p.nombre, p.legacy_id
    limit p_limite offset p_desde;
end $function$;
CREATE OR REPLACE FUNCTION public.guardar_producto_erp(p_id text, p_tipo text, p_nombre text, p_categoria text, p_marca text, p_descripcion text, p_unidad text, p_sku text, p_codigo_barras text, p_costo numeric, p_precio numeric, p_activo boolean)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actual public.productos;
  v_nuevo public.productos;
  v_nombre text := btrim(p_nombre);
  v_categoria text := coalesce(nullif(btrim(p_categoria), ''), 'General');
  v_marca text := coalesce(btrim(p_marca), '');
  v_descripcion text := coalesce(btrim(p_descripcion), '');
  v_unidad text := upper(coalesce(nullif(btrim(p_unidad), ''), case when p_tipo = 'servicio' then 'SERV' else 'UND' end));
  v_sku text := nullif(upper(btrim(p_sku)), '');
  v_codigo text := nullif(btrim(p_codigo_barras), '');
  v_slug text;
  v_choque text;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or length(p_id) not between 1 and 250 or coalesce(p_tipo, '') not in ('almacenable', 'servicio')
     or p_activo is null
     or coalesce(length(v_nombre), 0) not between 2 and 120 or length(v_categoria) > 60
     or length(v_marca) > 60 or length(v_descripcion) > 500 or length(v_unidad) > 12
     or (v_sku is not null and v_sku !~ '^[A-Z0-9._-]{1,40}$')
     or (v_codigo is not null and v_codigo !~ '^[0-9A-Za-z-]{1,40}$')
     or (p_costo is not null and (p_costo < 0 or p_costo > 99999999.99 or scale(p_costo) > 2))
     or (p_precio is not null and (p_precio < 0 or p_precio > 99999999.99 or scale(p_precio) > 2)) then
    raise exception 'Datos del producto inválidos' using errcode = '22023';
  end if;

  select p.nombre into v_choque from public.productos p
    where p.legacy_id <> p_id and ((v_sku is not null and p.sku = v_sku)
      or (v_codigo is not null and p.codigo_barras = v_codigo))
    limit 1;
  if found then
    raise exception 'El SKU o código de barras ya pertenece a "%"', v_choque using errcode = '23505';
  end if;

  select * into v_actual from public.productos where legacy_id = p_id for update;
  if found then
    if v_actual.tipo <> p_tipo then
      raise exception 'No se puede cambiar el tipo de un artículo existente' using errcode = '22023';
    end if;
    update public.productos set nombre = v_nombre, categoria = v_categoria, marca = v_marca,
      descripcion = v_descripcion, unidad = v_unidad, sku = v_sku, codigo_barras = v_codigo,
      costo = p_costo, precio_minorista = p_precio, activo = p_activo, actualizado_en = now()
    where legacy_id = p_id returning * into v_nuevo;
    if to_jsonb(v_actual) - 'actualizado_en' is distinct from to_jsonb(v_nuevo) - 'actualizado_en' then
      insert into public.auditoria(actor_id, tabla, registro_id, operacion, antes, despues)
      values (auth.uid(), 'productos', md5(p_id)::uuid, 'UPDATE', to_jsonb(v_actual), to_jsonb(v_nuevo));
    end if;
    return p_id;
  end if;

  if p_id !~ '^prd-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Identificador de alta inválido' using errcode = '22023';
  end if;
  if p_tipo = 'almacenable' then
    v_slug := btrim(regexp_replace(lower(translate(v_nombre, 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunaeiouun')),
      '[^a-z0-9]+', '-', 'g'), '-');
    v_slug := left(coalesce(nullif(v_slug, ''), 'producto'), 80);
    v_slug := btrim(v_slug, '-') || '-' || substr(md5(p_id), 1, 6);
  end if;
  insert into public.productos(legacy_id, slug, nombre, categoria, marca, descripcion, unidad, tipo, activo,
    costo, precio_minorista, sku, codigo_barras, creado_en, actualizado_en)
  values (p_id, v_slug, v_nombre, v_categoria, v_marca, v_descripcion, v_unidad, p_tipo, p_activo,
    p_costo, p_precio, v_sku, v_codigo, now(), now())
  returning * into v_nuevo;
  insert into public.auditoria(actor_id, tabla, registro_id, operacion, antes, despues)
  values (auth.uid(), 'productos', md5(p_id)::uuid, 'INSERT', null, to_jsonb(v_nuevo));
  return p_id;
end $function$;
CREATE OR REPLACE FUNCTION public.actualizar_regimen_tributario(p_regimen text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_regimen, '') not in ('NRUS', 'RER', 'RMT', 'GENERAL') then
    raise exception 'Régimen inválido' using errcode = '22023';
  end if;
  update public.empresa set regimen_tributario = p_regimen where legacy_id = 'config-empresa';
  if not found then
    raise exception 'Primero registra los datos de la empresa' using errcode = '22023';
  end if;
  insert into public.auditoria(actor_id, tabla, registro_id, operacion, antes, despues)
  values (auth.uid(), 'empresa', md5('config-empresa')::uuid, 'UPDATE', null,
    jsonb_build_object('regimen_tributario', p_regimen));
  return p_regimen;
end $function$;
CREATE OR REPLACE FUNCTION public.documento_venta_erp(p_venta uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rol text := privado.rol_sistema();
  v_venta public.ventas_taller;
begin
  if coalesce(v_rol, '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_venta from public.ventas_taller where id = p_venta;
  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'venta', jsonb_build_object(
      'id', v_venta.id,
      'numero', v_venta.numero,
      'cliente', v_venta.cliente,
      'documento', v_venta.documento,
      'placa', v_venta.placa,
      'subtotal', v_venta.subtotal,
      'igv', v_venta.igv,
      'total', v_venta.total,
      'registrada', v_venta.registrada,
      'anulada', v_venta.anulada,
      'telefono', (select c.telefono from public.clientes c where c.id = v_venta.cliente_mostrador_id),
      'atendido_por', (select p.nombre from public.perfiles p where p.id = v_venta.registrada_por)
    ),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'orden', i.orden, 'tipo', i.tipo, 'descripcion', i.descripcion,
        'cantidad', i.cantidad, 'subtotal', i.subtotal,
        'unidad', (select p.unidad from public.productos p where p.legacy_id = i.producto_id)
      ) order by i.orden)
      from public.ventas_taller_items i where i.venta_id = v_venta.id
    ), '[]'::jsonb),
    'cobros', coalesce((
      select jsonb_agg(jsonb_build_object('importe', c.importe, 'medio', c.medio) order by c.registrado)
      from public.ventas_taller_cobros c where c.venta_id = v_venta.id
    ), '[]'::jsonb),
    'devuelto', coalesce((
      select d.importe from public.devoluciones_mostrador d where d.venta_id = v_venta.id
    ), 0),
    'emisor', (
      select jsonb_build_object('nombre', e.nombre, 'nombre_comercial', e.nombre_comercial, 'ruc', e.ruc,
        'direccion', concat_ws(', ', nullif(e.direccion, ''), nullif(e.ciudad, '')),
        'telefono', e.telefono, 'correo', e.email)
      from public.empresa e where e.legacy_id = 'config-empresa'
    ),
    'cpe', case when v_rol in ('admin', 'caja') then (
      select jsonb_build_object('tipo', c.tipo, 'serie', c.serie, 'numero', c.numero, 'estado', c.estado,
        'ambiente', c.ambiente, 'receptor', c.receptor, 'documento', c.documento, 'direccion', c.direccion,
        'fecha_emision', c.fecha_emision, 'pdf', c.pdf)
      from public.cpe_ventas_erp c where c.venta_id = v_venta.id
    ) end
  );
end $function$;
CREATE OR REPLACE FUNCTION public.registrar_respuesta_cpe(p_id uuid, p_estado text, p_codigo text, p_mensaje text, p_hash text, p_pdf text, p_xml text, p_cdr text, p_proveedor text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_cpe public.cpe_ventas_erp;
begin
  if coalesce(p_estado, '') not in ('pendiente', 'incierto', 'aceptado', 'rechazado')
     or (p_estado = 'aceptado' and p_codigo is distinct from '0')
     or coalesce(p_proveedor, '') not in ('simulado', 'pse') then
    raise exception 'Estado fiscal inválido' using errcode = '22023';
  end if;
  select * into v_cpe from public.cpe_ventas_erp where id = p_id for update;
  if not found or v_cpe.estado not in ('enviando', 'pendiente', 'incierto') then
    return false;
  end if;
  -- Un comprobante simulado nunca puede quedar como aceptado en producción.
  if p_proveedor = 'simulado' and v_cpe.ambiente <> 'pruebas' then
    raise exception 'El modo simulado solo opera en el ambiente de pruebas' using errcode = '22023';
  end if;
  update public.cpe_ventas_erp set
    estado = p_estado,
    codigo = left(p_codigo, 24),
    mensaje = left(nullif(btrim(p_mensaje), ''), 500),
    hash = case when p_estado = 'aceptado' then left(p_hash, 200) end,
    pdf = case when p_estado = 'aceptado' then left(p_pdf, 2048) end,
    xml = case when p_estado = 'aceptado' then left(p_xml, 2048) end,
    cdr = case when p_estado = 'aceptado' then left(p_cdr, 2048) end,
    proveedor = p_proveedor,
    actualizada = now()
  where id = p_id;
  return true;
end $function$;
CREATE OR REPLACE FUNCTION public.actualizar_cliente(p_id uuid, p_nombre text, p_documento text, p_telefono text, p_activo boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rol text := coalesce(privado.rol_sistema(), '');
  v_cliente public.clientes;
  v_nombre text := btrim(coalesce(p_nombre, ''));
  v_documento text := nullif(btrim(p_documento), '');
  v_telefono text := nullif(btrim(p_telefono), '');
begin
  if v_rol not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_cliente from public.clientes where id = p_id for update;
  if not found then
    raise exception 'Cliente no encontrado' using errcode = '22023';
  end if;
  if p_activo is null or (v_rol <> 'admin' and p_activo is distinct from v_cliente.activo) then
    raise exception 'Solo administración puede activar o desactivar clientes' using errcode = '42501';
  end if;
  if length(v_nombre) not between 2 and 120 or length(v_telefono) > 25 or length(v_documento) > 25
    or (v_documento is not null and privado.normalizar_documento_cliente(v_documento) is null) then
    raise exception 'Revisa el nombre, el DNI/RUC y el teléfono' using errcode = '22023';
  end if;
  if v_documento is not null and exists (
    select 1 from public.clientes c
    where c.id <> p_id and (c.documento = v_documento
      or c.documento_normalizado = privado.normalizar_documento_cliente(v_documento))
  ) then
    raise exception 'Otro cliente ya tiene ese DNI/RUC' using errcode = '22023';
  end if;
  update public.clientes
  set nombre = v_nombre, documento = v_documento, telefono = v_telefono, activo = p_activo
  where id = p_id;
end $function$;
CREATE OR REPLACE FUNCTION public.editar_cotizacion(p_visita uuid, p_descripcion text, p_subtotal numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rol text := coalesce(privado.rol_sistema(), '');
  v_visita public.visitas;
  v_cotizacion public.cotizaciones;
  v_descripcion text := btrim(coalesce(p_descripcion, ''));
begin
  if v_rol not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_descripcion) not between 2 and 1000 or p_subtotal is null or p_subtotal < 0
    or p_subtotal > 8474576271.17 or scale(p_subtotal) > 2 then
    raise exception 'Revisa la descripción y el subtotal' using errcode = '22023';
  end if;
  select * into v_visita from public.visitas where id = p_visita for update;
  if not found then
    raise exception 'Visita no encontrada' using errcode = '22023';
  end if;
  select * into v_cotizacion from public.cotizaciones where visita_id = p_visita for update;
  if not found or v_cotizacion.rechazada is not null then
    raise exception 'La visita no tiene una cotización vigente' using errcode = '22023';
  end if;
  if exists (select 1 from public.ventas_taller where visita_id = p_visita and anulada is null) then
    raise exception 'La cotización ya tiene una venta. Anula la venta para corregirla' using errcode = '22023';
  end if;
  if v_visita.estado not in ('cotizado', 'aprobado') and v_rol <> 'admin' then
    raise exception 'Con el trabajo en curso, solo administración corrige la cotización' using errcode = '42501';
  end if;
  update public.cotizaciones set descripcion = v_descripcion, subtotal = p_subtotal
  where id = v_cotizacion.id;
  -- Una cotización aprobada que cambia vuelve a requerir la aprobación del cliente.
  if v_visita.estado = 'aprobado' then
    update public.visitas set estado = 'cotizado' where id = p_visita;
  end if;
end $function$;
CREATE OR REPLACE FUNCTION public.editar_compra_erp(p_compra uuid, p_lineas jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_compra public.compras_erp;
  v_linea jsonb;
  v_posicion bigint;
  v_nombre text;
  v_total numeric;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if jsonb_typeof(p_lineas) is distinct from 'array' or jsonb_array_length(p_lineas) not between 1 and 20 then
    raise exception 'Registra entre una y veinte líneas' using errcode = '22023';
  end if;
  select * into v_compra from public.compras_erp where id = p_compra for update;
  if not found then
    raise exception 'Orden no encontrada' using errcode = '22023';
  end if;
  if v_compra.recibida_en is not null or v_compra.anulada is not null then
    raise exception 'Solo se corrige una orden pendiente de recepción' using errcode = '22023';
  end if;
  delete from public.lineas_compra_erp where compra_id = p_compra;
  for v_linea, v_posicion in select value, ordinality from jsonb_array_elements(p_lineas) with ordinality loop
    if coalesce(length(v_linea->>'producto'), 0) not between 1 and 250
      or coalesce(length(v_linea->>'almacen'), 0) not between 1 and 250
      or coalesce(v_linea->>'cantidad', '') !~ '^[0-9]{1,5}(\.[0-9]{1,3})?$'
      or coalesce(v_linea->>'costo', '') !~ '^[0-9]{1,8}(\.[0-9]{1,2})?$' then
      raise exception 'Línea de compra inválida' using errcode = '22023';
    end if;
    if (v_linea->>'cantidad')::numeric <= 0 or (v_linea->>'costo')::numeric <= 0 then
      raise exception 'Cantidad y costo deben ser positivos' using errcode = '22023';
    end if;
    select p.nombre into v_nombre from public.productos p
    where p.legacy_id = v_linea->>'producto' and p.activo and p.tipo = 'almacenable';
    if not found or not exists (select 1 from public.almacenes_stock_erp() a where a.id = v_linea->>'almacen') then
      raise exception 'Producto o almacén no disponible' using errcode = '22023';
    end if;
    if exists (select 1 from public.lineas_compra_erp l where l.compra_id = p_compra
      and l.producto = v_linea->>'producto' and l.almacen = v_linea->>'almacen') then
      raise exception 'Cada producto y almacén va en una sola línea' using errcode = '22023';
    end if;
    insert into public.lineas_compra_erp (compra_id, orden, producto, producto_nombre, almacen, cantidad, costo_unitario)
    values (p_compra, v_posicion::int, v_linea->>'producto', v_nombre, v_linea->>'almacen',
      (v_linea->>'cantidad')::numeric, (v_linea->>'costo')::numeric);
  end loop;
  select sum(subtotal) into v_total from public.lineas_compra_erp where compra_id = p_compra;
  update public.compras_erp set total = v_total where id = p_compra;
  return p_compra;
end $function$;
CREATE OR REPLACE FUNCTION public.anular_compra_erp(p_compra uuid, p_motivo text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_compra public.compras_erp;
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo de la anulación' using errcode = '22023';
  end if;
  select * into v_compra from public.compras_erp where id = p_compra for update;
  if not found then
    raise exception 'Orden no encontrada' using errcode = '22023';
  end if;
  if v_compra.anulada is not null then return; end if;
  if v_compra.recibida_en is not null then
    raise exception 'La orden ya se recibió: registra la devolución al proveedor' using errcode = '22023';
  end if;
  update public.compras_erp set anulada = now(), anulada_por = auth.uid(), motivo_anulacion = v_motivo
  where id = p_compra;
end $function$;
CREATE OR REPLACE FUNCTION privado.impedir_cobro_con_nota()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if exists (select 1 from public.notas_credito_erp where venta_id = new.venta_id) then
    raise exception 'La venta tiene una nota de crédito' using errcode = '22023';
  end if;
  return new;
end $function$;
CREATE OR REPLACE FUNCTION public.preparar_nota_credito(p_venta uuid, p_ambiente text, p_serie text, p_primer_numero integer, p_tipo_nota text, p_motivo text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_venta public.ventas_taller;
  v_cpe public.cpe_ventas_erp;
  v_existente public.notas_credito_erp;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_serie text := upper(btrim(coalesce(p_serie, '')));
  v_numero int;
  v_id uuid;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_tipo_nota, '') not in ('01','02','06') or length(v_motivo) not between 3 and 240
    or v_serie !~ '^[BF][A-Z0-9]{3}$' or p_primer_numero is null or p_primer_numero not between 1 and 99999999 then
    raise exception 'Revisa el tipo de nota, el motivo y la serie' using errcode = '22023';
  end if;
  select * into strict v_venta from public.ventas_taller where id = p_venta for update;
  select * into v_cpe from public.cpe_ventas_erp where venta_id = p_venta;
  if not found or v_cpe.estado <> 'aceptado' then
    raise exception 'La nota de crédito requiere un comprobante aceptado por SUNAT' using errcode = '22023';
  end if;
  if v_cpe.ambiente <> p_ambiente then
    raise exception 'El comprobante se emitió en otro ambiente' using errcode = '22023';
  end if;
  if left(v_serie, 1) <> left(v_cpe.serie, 1) then
    raise exception 'La serie de la nota debe empezar con la misma letra que el comprobante' using errcode = '22023';
  end if;
  if v_venta.anulada is not null then
    raise exception 'La venta ya está anulada' using errcode = '22023';
  end if;
  if exists (select 1 from public.cpe_ventas_erp where ambiente = p_ambiente and serie = v_serie) then
    raise exception 'La nota de crédito necesita una serie propia, distinta de la de boletas y facturas' using errcode = '22023';
  end if;
  select * into v_existente from public.notas_credito_erp where venta_id = p_venta;
  if found then
    if v_existente.serie = v_serie and v_existente.tipo_nota = p_tipo_nota and v_existente.motivo = v_motivo then
      return v_existente.id;
    end if;
    raise exception 'La venta ya tiene una nota de crédito' using errcode = '22023';
  end if;
  insert into public.series_cpe_erp (ambiente, serie, siguiente)
  values (p_ambiente, v_serie, p_primer_numero) on conflict do nothing;
  update public.series_cpe_erp set siguiente = siguiente + 1
  where ambiente = p_ambiente and serie = v_serie and siguiente <= 99999999
  returning siguiente - 1 into strict v_numero;
  insert into public.notas_credito_erp
    (venta_id, cpe_id, ambiente, tipo_afectado, serie, numero, tipo_nota, motivo, fecha_emision, creado_por)
  values
    (p_venta, v_cpe.id, p_ambiente, v_cpe.tipo, v_serie, v_numero, p_tipo_nota, v_motivo,
     (now() at time zone 'America/Lima')::date, auth.uid())
  returning id into v_id;
  return v_id;
end $function$;
CREATE OR REPLACE FUNCTION public.iniciar_envio_nota_credito(p_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  update public.notas_credito_erp set estado = 'enviando', actualizada = now()
  where id = p_id and estado = 'preparado' and fecha_emision = (now() at time zone 'America/Lima')::date;
  return found;
end $function$;
CREATE OR REPLACE FUNCTION public.notas_credito_por_consultar()
 RETURNS TABLE(id uuid, venta_id uuid, serie text, numero integer, estado text, actualizada timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select n.id, n.venta_id, n.serie, n.numero, n.estado, n.actualizada
  from public.notas_credito_erp n
  where privado.rol_sistema() = 'admin' and n.estado in ('enviando', 'pendiente', 'incierto')
  order by n.actualizada;
$function$;
CREATE OR REPLACE FUNCTION public.registrar_respuesta_nota_credito(p_id uuid, p_estado text, p_codigo text, p_mensaje text, p_hash text, p_pdf text, p_xml text, p_cdr text, p_proveedor text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_nota public.notas_credito_erp;
begin
  if coalesce(p_estado, '') not in ('pendiente', 'incierto', 'aceptado', 'rechazado')
     or (p_estado = 'aceptado' and p_codigo is distinct from '0')
     or coalesce(p_proveedor, '') not in ('simulado', 'pse') then
    raise exception 'Estado fiscal inválido' using errcode = '22023';
  end if;
  select * into v_nota from public.notas_credito_erp where id = p_id for update;
  if not found or v_nota.estado not in ('enviando', 'pendiente', 'incierto') then
    return false;
  end if;
  if p_proveedor = 'simulado' and v_nota.ambiente <> 'pruebas' then
    raise exception 'El modo simulado solo opera en el ambiente de pruebas' using errcode = '22023';
  end if;
  update public.notas_credito_erp set
    estado = p_estado,
    codigo = left(p_codigo, 24),
    mensaje = left(nullif(btrim(p_mensaje), ''), 500),
    hash = case when p_estado = 'aceptado' then left(p_hash, 200) end,
    pdf = case when p_estado = 'aceptado' then left(p_pdf, 2048) end,
    xml = case when p_estado = 'aceptado' then left(p_xml, 2048) end,
    cdr = case when p_estado = 'aceptado' then left(p_cdr, 2048) end,
    proveedor = p_proveedor,
    actualizada = now()
  where id = p_id;
  return true;
end $function$;
CREATE OR REPLACE FUNCTION public.dashboard_erp(p_vista text, p_anio integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_ahora timestamp := now() at time zone 'America/Lima';
  v_actual integer := extract(year from v_ahora)::integer;
  v_hoy timestamptz := date_trunc('day', v_ahora) at time zone 'America/Lima';
  v_ruc boolean := p_vista = 'ruc';
  v_desde timestamptz;
  v_hasta timestamptz;
  v_desde_ant timestamptz;
  v_hasta_ant timestamptz;
  v_mes_final timestamp;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_vista, '') not in ('demo', 'ruc') or p_anio is null or p_anio not between 2000 and v_actual then
    raise exception 'Vista o año inválido' using errcode = '22023';
  end if;

  v_desde := make_timestamp(p_anio, 1, 1, 0, 0, 0) at time zone 'America/Lima';
  v_desde_ant := make_timestamp(p_anio - 1, 1, 1, 0, 0, 0) at time zone 'America/Lima';
  if p_anio = v_actual then
    v_hasta := now();
    v_hasta_ant := (v_ahora - interval '1 year') at time zone 'America/Lima';
    v_mes_final := date_trunc('month', v_ahora);
  else
    v_hasta := make_timestamp(p_anio + 1, 1, 1, 0, 0, 0) at time zone 'America/Lima';
    v_hasta_ant := v_desde;
    v_mes_final := make_timestamp(p_anio, 12, 1, 0, 0, 0);
  end if;

  return (
    with ventas as (
      select v.id, v.total, v.registrada,
        exists (
          select 1 from public.cpe_ventas_erp c
          where c.venta_id = v.id and c.ambiente = 'produccion' and c.estado = 'aceptado'
        ) and not exists (
          select 1 from public.notas_credito_erp n
          where n.venta_id = v.id and n.ambiente = 'produccion' and n.estado = 'aceptado'
        ) as fiscal
      from public.ventas_taller v
      where v.anulada is null
    ),
    vigentes as (
      select * from ventas where not v_ruc or fiscal
    ),
    compras as (
      select c.total, c.recibida_en from public.compras_erp c where c.recibida_en is not null
    ),
    meses as (
      select generate_series(v_mes_final - interval '11 months', v_mes_final, interval '1 month') as mes
    ),
    serie as (
      select to_char(m.mes, 'YYYY-MM') as mes,
        coalesce((select sum(total) from vigentes
          where registrada >= m.mes at time zone 'America/Lima'
            and registrada < (m.mes + interval '1 month') at time zone 'America/Lima'), 0) as ventas,
        coalesce((select sum(total) from compras
          where recibida_en >= m.mes at time zone 'America/Lima'
            and recibida_en < (m.mes + interval '1 month') at time zone 'America/Lima'), 0) as compras
      from meses m
    ),
    top as (
      select coalesce(p.nombre, i.descripcion) as nombre, i.tipo,
        sum(i.cantidad) as cantidad, sum(i.subtotal) as base
      from public.ventas_taller_items i
      join vigentes v on v.id = i.venta_id
      left join public.productos p on p.legacy_id = i.producto_id
      where v.registrada >= v_desde and v.registrada < v_hasta
      group by coalesce(p.nombre, i.descripcion), i.tipo
      order by sum(i.cantidad) desc, sum(i.subtotal) desc, 1
      limit 10
    ),
    cpe as (
      select c.estado, count(*) as cantidad, coalesce(sum(v.total), 0) as importe
      from public.cpe_ventas_erp c join public.ventas_taller v on v.id = c.venta_id
      where c.ambiente = 'produccion'
        and c.fecha_emision >= make_date(p_anio, 1, 1) and c.fecha_emision < make_date(p_anio + 1, 1, 1)
      group by c.estado
    ),
    caja as (
      select coalesce(sum(r.efectivo_esperado), 0) as efectivo, count(*) as turnos
      from public.resumen_turnos_caja r where r.cerrada is null
    ),
    cobros_hoy as (
      select c.medio, sum(c.importe) as importe from public.ventas_taller_cobros c
      join vigentes v on v.id = c.venta_id
      where c.registrado >= v_hoy
      group by c.medio
    ),
    anios as (
      select v_actual as anio
      union select extract(year from registrada at time zone 'America/Lima')::integer from public.ventas_taller
      union select extract(year from recibida_en at time zone 'America/Lima')::integer from compras
    )
    select jsonb_build_object(
      'vista', p_vista,
      'anio', p_anio,
      'anio_en_curso', p_anio = v_actual,
      'anios', (select jsonb_agg(anio order by anio desc) from anios where anio between 2000 and v_actual),
      'generado', now(),
      'regimen_tributario', (select regimen_tributario from public.empresa where legacy_id = 'config-empresa'),
      'ruc', (select ruc from public.empresa where legacy_id = 'config-empresa'),
      'ventas_anio', coalesce((select sum(total) from vigentes where registrada >= v_desde and registrada < v_hasta), 0),
      'ventas_cantidad_anio', (select count(*) from vigentes where registrada >= v_desde and registrada < v_hasta),
      'ventas_anio_anterior', coalesce((select sum(total) from vigentes where registrada >= v_desde_ant and registrada < v_hasta_ant), 0),
      'ventas_totales_anio', coalesce((select sum(total) from ventas where registrada >= v_desde and registrada < v_hasta), 0),
      'ventas_fiscales_anio', coalesce((select sum(total) from ventas where fiscal and registrada >= v_desde and registrada < v_hasta), 0),
      'ventas_hoy', coalesce((select sum(total) from vigentes where registrada >= v_hoy), 0),
      'compras_anio', coalesce((select sum(total) from compras where recibida_en >= v_desde and recibida_en < v_hasta), 0),
      'compras_cantidad_anio', (select count(*) from compras where recibida_en >= v_desde and recibida_en < v_hasta),
      'compras_anio_anterior', coalesce((select sum(total) from compras where recibida_en >= v_desde_ant and recibida_en < v_hasta_ant), 0),
      'cxp_pendiente', coalesce((select sum(c.total) from public.compras_erp c where c.recibida_en is not null), 0)
        - coalesce((select sum(p.importe) from public.pagos_proveedor_erp p), 0),
      'productos_activos', (select count(*) from public.productos where activo and tipo = 'almacenable'),
      'servicios_activos', (select count(*) from public.productos where activo and tipo = 'servicio'),
      'caja_efectivo', (select efectivo from caja),
      'caja_turnos_abiertos', (select turnos from caja),
      'cobros_hoy', coalesce((select jsonb_object_agg(medio, importe) from cobros_hoy), '{}'::jsonb),
      'cpe', coalesce((select jsonb_object_agg(estado, jsonb_build_object('cantidad', cantidad, 'importe', importe)) from cpe), '{}'::jsonb),
      'doce_meses', coalesce((select jsonb_agg(jsonb_build_object(
          'mes', mes, 'ventas', ventas, 'compras', compras, 'diferencia', ventas - compras) order by mes) from serie), '[]'::jsonb),
      'top_productos', coalesce((select jsonb_agg(jsonb_build_object(
          'nombre', nombre, 'tipo', tipo, 'cantidad', cantidad, 'base', base)
          order by cantidad desc, base desc, nombre) from top), '[]'::jsonb)
    )
  );
end $function$;
CREATE OR REPLACE FUNCTION privado.revision_acta(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare
  v_puntos constant text[] := array['pintura', 'parabrisas', 'lunas', 'espejos', 'luces', 'aros', 'tapas',
    'llantas', 'repuesto', 'herramientas', 'plumillas', 'radio', 'tapiz'];
  v_items jsonb;
  v_detalle text;
  v_objetos text;
  v_llaves text;
begin
  if p is null or p = '{}'::jsonb or jsonb_typeof(p) = 'null' then
    return '{}'::jsonb;
  end if;
  if jsonb_typeof(p) <> 'object' or jsonb_typeof(p->'items') is distinct from 'object' then
    raise exception 'Revisión del vehículo inválida' using errcode = '22023';
  end if;
  v_items := p->'items';
  if (select count(*) from jsonb_object_keys(v_items)) <> cardinality(v_puntos)
     or exists (
       select 1 from jsonb_each(v_items) e
       where not (e.key = any (v_puntos)) or jsonb_typeof(e.value) <> 'string'
         or e.value #>> '{}' not in ('bien', 'danado', 'falta')
     ) then
    raise exception 'Revisa todos los puntos del vehículo' using errcode = '22023';
  end if;
  v_detalle := btrim(coalesce(p->>'detalle', ''));
  v_objetos := btrim(coalesce(p->>'objetos', ''));
  v_llaves := btrim(coalesce(p->>'llaves', ''));
  if length(v_detalle) > 1000 or length(v_objetos) > 500 or v_llaves !~ '^([0-9]{1,2})?$' then
    raise exception 'Revisión del vehículo inválida' using errcode = '22023';
  end if;
  if v_detalle = '' and exists (select 1 from jsonb_each_text(v_items) e where e.value <> 'bien') then
    raise exception 'Describe los daños o faltantes marcados' using errcode = '22023';
  end if;
  return jsonb_build_object('items', v_items, 'detalle', v_detalle, 'objetos', v_objetos,
    'llaves', nullif(v_llaves, '')::integer);
end $function$;
CREATE OR REPLACE FUNCTION privado.datos_acta(p jsonb, p_tipo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare
  v_combustible text := nullif(btrim(coalesce(p->>'combustible', '')), '');
  v_nombre text := nullif(btrim(coalesce(p->>'firmante_nombre', '')), '');
  v_documento text := nullif(upper(regexp_replace(coalesce(p->>'firmante_documento', ''), '\s', '', 'g')), '');
  v_calidad text := nullif(btrim(coalesce(p->>'firmante_calidad', '')), '');
  v_conforme boolean;
  v_observacion text := nullif(btrim(coalesce(p->>'observacion_cliente', '')), '');
begin
  if v_combustible is not null and v_combustible not in ('vacío', '1/4', '1/2', '3/4', 'lleno') then
    raise exception 'Nivel de combustible inválido' using errcode = '22023';
  end if;
  if v_nombre is not null and length(v_nombre) not between 2 and 120 then
    raise exception 'Nombre de quien firma inválido' using errcode = '22023';
  end if;
  if v_documento is not null and v_documento !~ '^[0-9A-Z-]{6,15}$' then
    raise exception 'Documento de quien firma inválido' using errcode = '22023';
  end if;
  if v_calidad is not null and v_calidad not in ('propietario', 'encargado', 'conductor', 'representante') then
    raise exception 'Calidad de quien firma inválida' using errcode = '22023';
  end if;
  if (v_nombre is null) <> (v_calidad is null) or (v_documento is not null and v_nombre is null) then
    raise exception 'Indica el nombre y la calidad de quien firma por el cliente' using errcode = '22023';
  end if;
  if p_tipo = 'salida' then
    v_conforme := case p->>'conforme' when 'true' then true when 'false' then false end;
    if p->>'conforme' is not null and v_conforme is null then
      raise exception 'Indica si el cliente recibe conforme' using errcode = '22023';
    end if;
    if v_conforme is false and v_observacion is null then
      raise exception 'Escribe la observación del cliente' using errcode = '22023';
    end if;
    if length(v_observacion) > 500 then
      raise exception 'La observación del cliente es demasiado larga' using errcode = '22023';
    end if;
  else
    v_observacion := null;
  end if;
  return jsonb_build_object('combustible', v_combustible, 'revision', privado.revision_acta(p->'revision'),
    'firmante_nombre', v_nombre, 'firmante_documento', v_documento, 'firmante_calidad', v_calidad,
    'conforme', v_conforme, 'observacion_cliente', v_observacion);
end $function$;
CREATE OR REPLACE FUNCTION public.ingresar_visita(p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare vehiculo public.vehiculos; visita public.visitas; km integer; observaciones text; v_acta jsonb;
begin
 if coalesce(privado.rol_sistema(),'') not in ('admin','vendedor') then raise exception 'Operación no autorizada'; end if;
 v_acta:=privado.datos_acta(p,'ingreso');
 select * into strict vehiculo from public.vehiculos where id=(p->>'vehiculo_id')::uuid for update;
 km:=(p->>'kilometraje')::int;
 observaciones:=left(coalesce(p->>'observaciones',''),2000);
 if km<vehiculo.kilometraje then raise exception 'Kilometraje inferior al registrado'; end if;
 insert into public.visitas(vehiculo_id,cliente_id,kilometraje,combustible,observaciones)
 values(vehiculo.id,vehiculo.cliente_id,km,v_acta->>'combustible',observaciones) returning * into visita;
 insert into public.actas(visita_id,vehiculo_id,cliente_id,tipo,kilometraje,combustible,observaciones,
   revision,firmante_nombre,firmante_documento,firmante_calidad,registrada_por)
 values(visita.id,vehiculo.id,vehiculo.cliente_id,'ingreso',km,visita.combustible,observaciones,
   v_acta->'revision',v_acta->>'firmante_nombre',v_acta->>'firmante_documento',v_acta->>'firmante_calidad',auth.uid());
 update public.vehiculos set kilometraje=km where id=vehiculo.id;
 return visita.id;
end $function$;
CREATE OR REPLACE FUNCTION public.retirar_sin_trabajo(p_visita uuid, p_motivo text, p_kilometraje integer)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select public.retirar_sin_trabajo(p_visita, p_motivo, p_kilometraje, '{}'::jsonb);
$function$;
CREATE OR REPLACE FUNCTION public.retirar_sin_trabajo(p_visita uuid, p_motivo text, p_kilometraje integer, p_salida jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_visita public.visitas;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_acta jsonb;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo del retiro' using errcode = '22023';
  end if;
  v_acta := privado.datos_acta(coalesce(p_salida, '{}'::jsonb), 'salida');
  select * into v_visita from public.visitas where id = p_visita for update;
  if not found then
    raise exception 'Visita no encontrada' using errcode = '22023';
  end if;
  if v_visita.estado not in ('ingresado', 'cotizado', 'aprobado') then
    raise exception 'El vehículo ya tiene trabajo en curso' using errcode = '22023';
  end if;
  if p_kilometraje is null or p_kilometraje < v_visita.kilometraje then
    raise exception 'Kilometraje inválido' using errcode = '22023';
  end if;
  if exists (select 1 from public.ventas_taller where visita_id = p_visita and anulada is null) then
    raise exception 'La visita tiene una venta vigente' using errcode = '22023';
  end if;
  update public.cotizaciones set rechazada = now(), motivo_rechazo = v_motivo
  where visita_id = p_visita and rechazada is null;
  insert into public.actas (visita_id, vehiculo_id, cliente_id, tipo, kilometraje, combustible, observaciones,
    revision, firmante_nombre, firmante_documento, firmante_calidad, conforme, observacion_cliente, registrada_por)
  values (v_visita.id, v_visita.vehiculo_id, v_visita.cliente_id, 'salida', p_kilometraje, v_acta->>'combustible',
    'Retiro sin trabajo: ' || v_motivo, v_acta->'revision', v_acta->>'firmante_nombre',
    v_acta->>'firmante_documento', v_acta->>'firmante_calidad', (v_acta->>'conforme')::boolean,
    v_acta->>'observacion_cliente', auth.uid());
  update public.vehiculos set kilometraje = p_kilometraje where id = v_visita.vehiculo_id;
  update public.visitas set estado = 'entregado', salida = now() where id = p_visita;
end $function$;
CREATE OR REPLACE FUNCTION public.completar_acta(p_visita uuid, p_tipo text, p jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_acta public.actas;
  v_datos jsonb;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_tipo is null or p_tipo not in ('ingreso', 'salida') then
    raise exception 'Tipo de acta inválido' using errcode = '22023';
  end if;
  select * into v_acta from public.actas where visita_id = p_visita and tipo = p_tipo for update;
  if not found then
    raise exception 'Acta no encontrada' using errcode = '22023';
  end if;
  if v_acta.revision <> '{}'::jsonb then
    raise exception 'El acta ya tiene su revisión registrada' using errcode = '22023';
  end if;
  v_datos := privado.datos_acta(coalesce(p, '{}'::jsonb), p_tipo);
  if v_datos->'revision' = '{}'::jsonb then
    raise exception 'Revisa todos los puntos del vehículo' using errcode = '22023';
  end if;
  update public.actas set
    revision = v_datos->'revision',
    combustible = coalesce(combustible, v_datos->>'combustible'),
    firmante_nombre = v_datos->>'firmante_nombre',
    firmante_documento = v_datos->>'firmante_documento',
    firmante_calidad = v_datos->>'firmante_calidad',
    conforme = (v_datos->>'conforme')::boolean,
    observacion_cliente = v_datos->>'observacion_cliente',
    registrada_por = coalesce(registrada_por, auth.uid())
  where id = v_acta.id;
end $function$;
CREATE OR REPLACE FUNCTION public.acta_visita_erp(p_visita uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_visita public.visitas;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_visita from public.visitas where id = p_visita;
  if not found then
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
      select jsonb_build_object('nombre', c.nombre, 'documento', c.documento, 'telefono', c.telefono)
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
          'firmante_nombre', a.firmante_nombre, 'firmante_documento', a.firmante_documento,
          'firmante_calidad', a.firmante_calidad, 'conforme', a.conforme,
          'observacion_cliente', a.observacion_cliente,
          'registrada_por', (select p.nombre from public.perfiles p where p.id = a.registrada_por))
        order by a.tipo)
      from public.actas a where a.visita_id = p_visita
    ), '[]'::jsonb),
    'cotizacion', (
      select jsonb_build_object('descripcion', q.descripcion, 'rechazada', q.rechazada is not null,
        'motivo_rechazo', q.motivo_rechazo)
      from public.cotizaciones q where q.visita_id = p_visita
    ),
    'orden', (
      select jsonb_build_object('descripcion', o.descripcion, 'garantia_dias', o.garantia_dias,
        'garantia_hasta', o.garantia_hasta,
        'mecanico', (select p.nombre from public.perfiles p where p.id = o.operador_id))
      from public.ordenes_trabajo o where o.visita_id = p_visita
    ),
    'trabajos', coalesce((
      select jsonb_agg(jsonb_build_object('tipo', i.tipo, 'descripcion', i.descripcion, 'cantidad', i.cantidad)
        order by i.orden)
      from public.ventas_taller_items i join public.ventas_taller v on v.id = i.venta_id
      where v.visita_id = p_visita and v.anulada is null
    ), '[]'::jsonb)
  );
end $function$;
CREATE OR REPLACE FUNCTION privado.estado_entrega(p_visita uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_cotizacion public.cotizaciones;
  v_venta uuid;
  v_total numeric := 0;
  v_cobrado numeric := 0;
  v_autorizacion jsonb;
  v_requiere boolean;
begin
  select * into v_cotizacion from public.cotizaciones where visita_id = p_visita;
  -- Sin cotización, cotización rechazada o trabajo sin costo: no hay nada que cobrar.
  v_requiere := found and v_cotizacion.rechazada is null and v_cotizacion.subtotal > 0;
  select v.id, v.total, coalesce((select sum(c.importe) from public.ventas_taller_cobros c where c.venta_id = v.id), 0)
    into v_venta, v_total, v_cobrado
  from public.ventas_taller v
  where v.visita_id = p_visita and v.anulada is null;
  select jsonb_build_object('motivo', a.motivo, 'saldo', a.saldo, 'autorizada', a.autorizada,
      'autorizada_por', coalesce(p.nombre, ''))
    into v_autorizacion
  from public.autorizaciones_entrega a left join public.perfiles p on p.id = a.autorizada_por
  where a.visita_id = p_visita;
  return jsonb_build_object(
    'requiere_cobro', v_requiere,
    'venta_id', v_venta,
    'total', coalesce(v_total, 0),
    'cobrado', coalesce(v_cobrado, 0),
    'saldo', greatest(coalesce(v_total, 0) - coalesce(v_cobrado, 0), 0),
    'autorizacion', v_autorizacion,
    'habilitada', not v_requiere or v_autorizacion is not null
      or (v_venta is not null and coalesce(v_total, 0) - coalesce(v_cobrado, 0) <= 0)
  );
end $function$;
CREATE OR REPLACE FUNCTION privado.verificar_entrega()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_estado jsonb;
begin
  if new.tipo <> 'salida' then
    return new;
  end if;
  v_estado := privado.estado_entrega(new.visita_id);
  if (v_estado->>'habilitada')::boolean then
    return new;
  end if;
  if v_estado->>'venta_id' is null then
    raise exception 'Registra la venta del servicio antes de entregar el vehículo, o pide la autorización del administrador'
      using errcode = '22023';
  end if;
  raise exception 'Falta cobrar S/ % de la venta. Registra el cobro o pide la autorización del administrador',
    to_char((v_estado->>'saldo')::numeric, 'FM999999990.00')
    using errcode = '22023';
end $function$;
CREATE OR REPLACE FUNCTION public.estado_entrega_erp(p_visita uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return privado.estado_entrega(p_visita);
end $function$;
CREATE OR REPLACE FUNCTION public.autorizar_entrega(p_visita uuid, p_motivo text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_estado public.visitas.estado%type;
  v_entrega jsonb;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Solo el administrador autoriza entregas con saldo pendiente' using errcode = '42501';
  end if;
  if length(v_motivo) not between 5 and 240 then
    raise exception 'Escribe el motivo de la autorización (5 a 240 caracteres)' using errcode = '22023';
  end if;
  select estado into v_estado from public.visitas where id = p_visita for update;
  if not found then
    raise exception 'Visita no encontrada' using errcode = '22023';
  end if;
  if v_estado <> 'listo' then
    raise exception 'Solo se autoriza la entrega de un vehículo listo' using errcode = '22023';
  end if;
  v_entrega := privado.estado_entrega(p_visita);
  if (v_entrega->>'habilitada')::boolean then
    raise exception 'La entrega no necesita autorización' using errcode = '22023';
  end if;
  insert into public.autorizaciones_entrega (visita_id, saldo, motivo, autorizada_por)
  values (p_visita,
    case when v_entrega->>'venta_id' is null then 0 else (v_entrega->>'saldo')::numeric end,
    v_motivo, auth.uid());
end $function$;

commit;
