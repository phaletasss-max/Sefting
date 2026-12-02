-- Phase 5 first increment: fiscal preparation only. NO fiscal sequence or external emission.
begin;
create table public.preparaciones_cpe (
 id uuid primary key default gen_random_uuid(), solicitud uuid not null unique,
 orden_id uuid not null references public.ordenes_trabajo(id), cotizacion_id uuid not null references public.cotizaciones(id),
 tipo text not null check(tipo in ('01','03')),
 estado text not null default 'preparado' check(estado in ('preparado','descartado')),
 receptor_tipo text not null check(receptor_tipo in ('1','6')),
 receptor_documento text not null, receptor_nombre text not null check(length(trim(receptor_nombre)) between 2 and 120),
 emisor_ruc text not null, emisor_nombre text not null, emisor_direccion text not null,
 moneda text not null default 'PEN' check(moneda='PEN'),
 forma_pago text not null check(forma_pago in ('contado','credito')),
 saldo_pendiente numeric(12,2) not null check(saldo_pendiente>=0), vencimiento date,
 subtotal numeric(12,2) not null check(subtotal>=0), igv numeric(12,2) not null check(igv>=0),
 total numeric(12,2) not null check(total>0 and total=subtotal+igv),
 tasa_igv numeric(5,2) not null check(tasa_igv=18),
 precio_incluye_igv boolean not null,
 actor_id uuid not null references public.perfiles(id), fecha timestamptz not null default now(),
 check((forma_pago='contado' and saldo_pendiente=0 and vencimiento is null) or (forma_pago='credito' and tipo='01' and saldo_pendiente>0 and saldo_pendiente<=total and vencimiento is not null))
);
create unique index preparacion_cpe_activa on public.preparaciones_cpe(orden_id) where estado='preparado';
create table public.preparacion_cpe_items (
 id uuid primary key default gen_random_uuid(), preparacion_id uuid not null references public.preparaciones_cpe(id),
 item_origen_id uuid not null references public.cotizacion_items(id), nombre text not null, unidad text not null,
 cantidad numeric(16,4) not null check(cantidad>0), precio_unitario numeric(12,2) not null,
 descuento_pct numeric(5,2) not null, descuento numeric(12,2) not null,
 subtotal numeric(12,2) not null, igv numeric(12,2) not null, total numeric(12,2) not null check(total=subtotal+igv),
 unique(preparacion_id,item_origen_id)
);
create table public.preparacion_cpe_descartes (
 id uuid primary key default gen_random_uuid(), preparacion_id uuid not null unique references public.preparaciones_cpe(id),
 motivo text not null check(length(trim(motivo)) between 2 and 500), actor_id uuid not null references public.perfiles(id), fecha timestamptz not null default now()
);
do $cpe$ declare t text; begin
 foreach t in array array['preparaciones_cpe','preparacion_cpe_items','preparacion_cpe_descartes'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create policy cpe_lectura on public.%I for select to authenticated using ((select privado.rol_sistema()) in (''admin'',''caja'',''vendedor''))',t);
 execute format('create trigger auditoria_cpe after insert or update on public.%I for each row execute function privado.registrar_auditoria()',t);
 end loop;
end $cpe$;
create trigger cpe_items_inmutables before update or delete on public.preparacion_cpe_items for each row execute function privado.kardex_inmutable();
create trigger cpe_descartes_inmutables before update or delete on public.preparacion_cpe_descartes for each row execute function privado.kardex_inmutable();
create function privado.proteger_preparacion_cpe() returns trigger language plpgsql set search_path='' as $cpe$
begin
 if tg_op='DELETE' then raise exception 'Preparación inmutable'; end if;
 if old.estado='preparado' and new.estado='descartado' and (to_jsonb(old)-'estado')=(to_jsonb(new)-'estado') and exists(select 1 from public.preparacion_cpe_descartes where preparacion_id=old.id) then return new; end if;
 raise exception 'Preparación inmutable';
end $cpe$;
create trigger proteger_cpe before update or delete on public.preparaciones_cpe for each row execute function privado.proteger_preparacion_cpe();
create function privado.ruc_formato_valido(p text) returns boolean language sql immutable set search_path='' as $cpe$
 select case when p ~ '^[0-9]{11}$' then right(p,1)::int=(11-(substring(p,1,1)::int*5+substring(p,2,1)::int*4+substring(p,3,1)::int*3+substring(p,4,1)::int*2+substring(p,5,1)::int*7+substring(p,6,1)::int*6+substring(p,7,1)::int*5+substring(p,8,1)::int*4+substring(p,9,1)::int*3+substring(p,10,1)::int*2)%11)%10 else false end
$cpe$;
create function public.preparar_cpe_erp(p_solicitud uuid,p_orden uuid,p_tipo text,p_doc_tipo text,p_documento text,p_nombre text,p_forma text,p_pendiente numeric default 0,p_vencimiento date default null) returns uuid
language plpgsql security definer set search_path='' as $cpe$
declare o public.ordenes_trabajo; v public.visitas; q public.cotizaciones; emp public.empresa; previo public.preparaciones_cpe; doc uuid; n integer; s numeric; i numeric; t numeric;
begin
 if coalesce(privado.rol_sistema(),'') not in ('admin','caja','vendedor') then raise exception 'Operación no autorizada'; end if;
 if p_solicitud is null or p_orden is null or p_tipo is null or p_tipo not in ('01','03') or p_doc_tipo is null or p_doc_tipo not in ('1','6') or p_documento is null or coalesce(length(trim(p_nombre)),0) not between 2 and 120 or p_forma is null or p_forma not in ('contado','credito') or p_pendiente is null or p_pendiente<0 or p_pendiente<>round(p_pendiente,2) then raise exception 'Datos de preparación inválidos'; end if;
 if (p_tipo='01' and p_doc_tipo<>'6') or (p_doc_tipo='6' and not privado.ruc_formato_valido(p_documento)) or (p_doc_tipo='1' and p_documento !~ '^[0-9]{8}$') then raise exception 'Documento receptor inválido'; end if;
 select * into v from public.visitas where id=(select visita_id from public.ordenes_trabajo where id=p_orden) for update;
 if not found then raise exception 'Orden inexistente'; end if;
 select * into strict o from public.ordenes_trabajo where id=p_orden for update;
 perform pg_catalog.pg_advisory_xact_lock(20261202090000);
 select * into previo from public.preparaciones_cpe where solicitud=p_solicitud;
 if found then
  if previo.orden_id is distinct from p_orden or previo.tipo is distinct from p_tipo or previo.receptor_tipo is distinct from p_doc_tipo or previo.receptor_documento is distinct from p_documento or previo.receptor_nombre is distinct from trim(p_nombre) or previo.forma_pago is distinct from p_forma or previo.saldo_pendiente is distinct from p_pendiente or previo.vencimiento is distinct from p_vencimiento then raise exception 'Solicitud reutilizada con datos distintos'; end if;
  return previo.id;
 end if;
 if o.cancelada_en is not null or v.estado='cancelado' then raise exception 'Orden cancelada'; end if;
 if exists(select 1 from public.preparaciones_cpe where orden_id=o.id and estado='preparado') then raise exception 'Ya existe una preparación activa'; end if;
 select * into q from public.cotizaciones where id=o.cotizacion_id and estado='aprobada' and not heredada;
 if not found or exists(select 1 from public.cotizacion_anulaciones where cotizacion_id=q.id) then raise exception 'Cotización aprobada con detalle requerida'; end if;
 if q.tasa_igv<>18 or exists(select 1 from public.cotizacion_items where cotizacion_id=q.id and (not afecto_igv or subtotal<=0 or igv<>round(subtotal*0.18,2))) then raise exception using message='Caso tributario requiere conciliación: solo gravado 18% sin diferencias por redondeo'; end if;
 select count(*),sum(subtotal),sum(igv),sum(total) into n,s,i,t from public.cotizacion_items where cotizacion_id=q.id;
 if n=0 or s is distinct from q.subtotal or i is distinct from q.igv or t is distinct from q.total or t<=0 then raise exception 'Importes no conciliados'; end if;
 if (p_forma='contado' and (p_pendiente<>0 or p_vencimiento is not null)) or (p_forma='credito' and (p_tipo<>'01' or p_pendiente<=0 or p_pendiente>t or p_vencimiento is null or p_vencimiento<=(now() at time zone 'America/Lima')::date)) then raise exception 'Forma de pago o vencimiento inválidos'; end if;
 select * into emp from public.empresa where legacy_id='config-empresa';
 if not found or not privado.ruc_formato_valido(emp.ruc) or coalesce(length(trim(emp.nombre)),0)<2 or coalesce(length(trim(emp.direccion)),0)<2 then raise exception 'Completar datos fiscales del emisor'; end if;
 insert into public.preparaciones_cpe(solicitud,orden_id,cotizacion_id,tipo,receptor_tipo,receptor_documento,receptor_nombre,emisor_ruc,emisor_nombre,emisor_direccion,forma_pago,saldo_pendiente,vencimiento,subtotal,igv,total,tasa_igv,precio_incluye_igv,actor_id)
 values(p_solicitud,o.id,q.id,p_tipo,p_doc_tipo,p_documento,trim(p_nombre),emp.ruc,emp.nombre,emp.direccion,p_forma,p_pendiente,p_vencimiento,s,i,t,q.tasa_igv,q.precio_incluye_igv,auth.uid()) returning id into doc;
 insert into public.preparacion_cpe_items(preparacion_id,item_origen_id,nombre,unidad,cantidad,precio_unitario,descuento_pct,descuento,subtotal,igv,total)
 select doc,id,nombre,unidad,cantidad,precio_unitario,descuento_pct,descuento,subtotal,igv,total from public.cotizacion_items where cotizacion_id=q.id;
 return doc;
end $cpe$;
create function public.descartar_preparacion_cpe_erp(p_id uuid,p_motivo text) returns void
language plpgsql security definer set search_path='' as $cpe$
declare d public.preparaciones_cpe;
begin
 if coalesce(privado.rol_sistema(),'')<>'admin' or coalesce(length(trim(p_motivo)),0) not between 2 and 500 then raise exception 'Autorización y motivo requeridos'; end if;
 select * into d from public.preparaciones_cpe where id=p_id for update;
 if not found then raise exception 'Preparación inexistente'; end if;
 if d.estado='descartado' then return; end if;
 insert into public.preparacion_cpe_descartes(preparacion_id,motivo,actor_id) values(d.id,trim(p_motivo),auth.uid());
 update public.preparaciones_cpe set estado='descartado' where id=d.id;
end $cpe$;
revoke all on function privado.proteger_preparacion_cpe(),privado.ruc_formato_valido(text),public.preparar_cpe_erp(uuid,uuid,text,text,text,text,text,numeric,date),public.descartar_preparacion_cpe_erp(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.preparar_cpe_erp(uuid,uuid,text,text,text,text,text,numeric,date),public.descartar_preparacion_cpe_erp(uuid,text) to authenticated;
commit;
