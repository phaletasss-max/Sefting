-- Reverse only before any new quotation or order. Reverse later migrations first.
begin;
do $$ begin
 if exists(select 1 from public.cotizacion_anulaciones) or exists(select 1 from public.cotizaciones where not heredada) or exists(select 1 from public.correlativos_internos where ultimo>0) then
 raise exception 'Hay documentos nuevos: requiere restauración de backup conciliado'; end if;
end $$;
drop trigger proteger_producto_erp on public.productos;
drop function privado.proteger_producto_erp();
drop function public.actualizar_vencimientos_erp(uuid,uuid);
drop function public.anular_cotizacion_erp(uuid,text);
drop table public.cotizacion_anulaciones;
drop function public.convertir_cotizacion_orden(uuid,uuid,text,integer);
drop function public.estado_cotizacion_erp(uuid,text,text);
drop function public.guardar_cotizacion_erp(jsonb);
drop function public.configurar_correlativo_erp(text,text,integer);
drop trigger historial_cotizacion on public.cotizaciones;
drop trigger proteger_cotizacion on public.cotizaciones;
drop view public.materiales_orden;
drop table public.orden_trabajo_items,public.cotizacion_items,public.cotizacion_historial;
drop function privado.historial_cotizacion(),privado.proteger_cotizacion(),privado.proteger_cotizacion_item(),privado.siguiente_correlativo(text);
drop table public.correlativos_internos;
alter table public.movimientos_kardex drop column orden_id;
alter table public.visitas drop constraint visitas_estado_check;
alter table public.visitas add constraint visitas_estado_check check(estado in ('ingresado','cotizado','aprobado','en_proceso','listo','entregado'));
alter table public.ordenes_trabajo drop column iniciada_en,drop column cancelada_en,drop column motivo_cancelacion,drop column cotizacion_id,drop column correlativo;
alter table public.cotizaciones drop column precio_incluye_igv,drop column tasa_igv,drop column estado,drop column revision,drop column cotizacion_padre_id,drop column vigente_hasta,drop column correlativo,drop column autor_id,drop column requiere_admin,drop column descuento_autorizado_por,drop column heredada,drop column descuento_total;
alter table public.cotizaciones add unique(visita_id);
alter table public.cotizaciones drop column igv,drop column total;
alter table public.cotizaciones add column igv numeric(12,2) generated always as (round(subtotal*0.18,2)) stored,add column total numeric(12,2) generated always as (round(subtotal*1.18,2)) stored;
create or replace function public.avanzar_visita(p jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare visita public.visitas; rol text; siguiente text; km integer; asignado uuid; garantia integer;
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
  insert into public.actas(visita_id,vehiculo_id,cliente_id,tipo,kilometraje,observaciones)
  values(visita.id,visita.vehiculo_id,visita.cliente_id,'salida',km,left(coalesce(p->>'observaciones',''),2000));
  update public.vehiculos set kilometraje=km where id=visita.vehiculo_id;
  update public.ordenes_trabajo set garantia_hasta=(now() at time zone 'America/Lima')::date+garantia_dias
  where visita_id=visita.id and garantia_dias>0;
  update public.visitas set salida=now() where id=visita.id;
 else raise exception 'Transición inválida'; end if;
 update public.visitas set estado=siguiente where id=visita.id;
end $$;

commit;
