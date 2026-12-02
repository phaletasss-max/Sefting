-- Preserve existing document amounts; new quotations use per-line snapshots.
alter table public.cotizaciones drop constraint cotizaciones_visita_id_key;
alter table public.cotizaciones alter column igv drop expression;
alter table public.cotizaciones alter column total drop expression;
alter table public.cotizaciones add column precio_incluye_igv boolean not null default false;
alter table public.cotizaciones add column tasa_igv numeric(5,2) not null default 18 check(tasa_igv between 0 and 100);
alter table public.cotizaciones add column estado text not null default 'borrador' check(estado in ('borrador','enviada','aprobada','rechazada','vencida','anulada'));
alter table public.cotizaciones add column revision integer not null default 1 check(revision>0);
alter table public.cotizaciones add column cotizacion_padre_id uuid references public.cotizaciones(id);
alter table public.cotizaciones add column vigente_hasta date;
alter table public.cotizaciones add column correlativo text unique;
alter table public.cotizaciones add column autor_id uuid references public.perfiles(id);
alter table public.cotizaciones add column requiere_admin boolean not null default false;
alter table public.cotizaciones add column descuento_autorizado_por uuid references public.perfiles(id);
alter table public.cotizaciones add column heredada boolean not null default false;
alter table public.cotizaciones add column descuento_total numeric(12,2) not null default 0 check(descuento_total>=0);
alter table public.cotizaciones add unique(visita_id,revision);
alter table public.cotizaciones add unique(id,visita_id);
update public.cotizaciones c set heredada=true,estado=case when v.estado in ('aprobado','en_proceso','listo','entregado') then 'aprobada' else 'enviada' end,
 vigente_hasta=(c.creada at time zone 'America/Lima')::date+15,correlativo='LEG-COT-'||upper(replace(c.id::text,'-',''))
from public.visitas v where c.visita_id=v.id;

create table public.correlativos_internos (
 id uuid primary key default gen_random_uuid(), tipo text not null unique check(tipo in ('cotizacion','orden','acta')),
 prefijo text not null unique check(prefijo ~ '^[A-Z0-9-]{1,20}$'), digitos integer not null default 6 check(digitos between 3 and 12),
 ultimo bigint not null default 0 check(ultimo>=0)
);
insert into public.correlativos_internos(tipo,prefijo) values('cotizacion','COT-'),('orden','OT-'),('acta','ACT-');
create function privado.siguiente_correlativo(p_tipo text) returns text
language plpgsql security definer set search_path='' as $$
declare c public.correlativos_internos;
begin
 update public.correlativos_internos set ultimo=ultimo+1 where tipo=p_tipo returning * into strict c;
 if length(c.ultimo::text)>c.digitos then raise exception 'Serie agotada'; end if;
 return c.prefijo||lpad(c.ultimo::text,c.digitos,'0');
end $$;
revoke all on function privado.siguiente_correlativo(text) from public,anon,authenticated;
create function public.configurar_correlativo_erp(p_tipo text,p_prefijo text,p_digitos integer) returns void
language plpgsql security definer set search_path='' as $$
begin
 if coalesce(privado.rol_sistema(),'')<>'admin' then raise exception 'Operación no autorizada'; end if;
 update public.correlativos_internos set prefijo=p_prefijo,digitos=p_digitos where tipo=p_tipo and ultimo=0;
 if not found then raise exception 'Serie en uso o inexistente'; end if;
end $$;
create table public.cotizacion_items (
 id uuid primary key default gen_random_uuid(), cotizacion_id uuid not null references public.cotizaciones(id),
 producto_id uuid not null references public.productos(id), nombre text not null, unidad text not null,
 cantidad numeric(16,4) not null check(cantidad>0), precio_unitario numeric(12,2) not null check(precio_unitario>=0),
 descuento_pct numeric(5,2) not null check(descuento_pct between 0 and 100), afecto_igv boolean not null, material boolean not null,
 subtotal numeric(12,2) not null check(subtotal>=0), descuento numeric(12,2) not null check(descuento>=0),
 igv numeric(12,2) not null check(igv>=0), total numeric(12,2) not null check(total=subtotal+igv)
);
create index cotizacion_items_documento on public.cotizacion_items(cotizacion_id);
create table public.cotizacion_historial (
 id uuid primary key default gen_random_uuid(), cotizacion_id uuid not null references public.cotizaciones(id),
 estado_anterior text, estado_nuevo text not null, actor_id uuid references public.perfiles(id),
 fecha timestamptz not null default now(), motivo text not null
);
insert into public.cotizacion_historial(cotizacion_id,estado_nuevo,motivo) select id,estado,'Migración de cotización existente' from public.cotizaciones;
create table public.orden_trabajo_items (
 id uuid primary key default gen_random_uuid(), orden_id uuid not null references public.ordenes_trabajo(id),
 producto_id uuid not null references public.productos(id), nombre text not null, unidad text not null,
 cantidad numeric(16,4) not null check(cantidad>0), material boolean not null
);
alter table public.ordenes_trabajo add column iniciada_en timestamptz;
update public.ordenes_trabajo set iniciada_en=creada;
alter table public.ordenes_trabajo add column cancelada_en timestamptz;
alter table public.ordenes_trabajo add column motivo_cancelacion text;
alter table public.visitas drop constraint visitas_estado_check;
alter table public.visitas add constraint visitas_estado_check check(estado in ('ingresado','cotizado','aprobado','asignado','en_proceso','listo','entregado','cancelado'));
alter table public.movimientos_kardex add column orden_id uuid references public.ordenes_trabajo(id);
create index kardex_orden_idx on public.movimientos_kardex(orden_id) where orden_id is not null;
alter table public.ordenes_trabajo add column cotizacion_id uuid unique;
alter table public.ordenes_trabajo add foreign key(cotizacion_id,visita_id) references public.cotizaciones(id,visita_id);
alter table public.ordenes_trabajo add column correlativo text unique;
update public.ordenes_trabajo o set cotizacion_id=c.id,correlativo='LEG-OT-'||upper(replace(o.id::text,'-',''))
from public.cotizaciones c where c.visita_id=o.visita_id;
do $$ declare t text; begin
 foreach t in array array['correlativos_internos','cotizacion_items','cotizacion_historial','orden_trabajo_items'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
 execute format('grant select on public.%I to authenticated',t);
 end loop;
end $$;
create policy correlativos_admin on public.correlativos_internos for select to authenticated using ((select privado.rol_sistema())='admin');
create policy cotizacion_items_lectura on public.cotizacion_items for select to authenticated using ((select privado.rol_sistema()) in ('admin','vendedor','caja'));
create policy cotizacion_historial_lectura on public.cotizacion_historial for select to authenticated using ((select privado.rol_sistema()) in ('admin','vendedor','caja'));
create policy orden_items_lectura on public.orden_trabajo_items for select to authenticated using (
 (select privado.rol_sistema()) in ('admin','vendedor','caja') or
 ((select privado.rol_sistema())='mecanico' and exists(select 1 from public.ordenes_trabajo o where o.id=orden_id and o.operador_id=auth.uid()))
);
create view public.materiales_orden with(security_invoker=true) as select orden_id,nombre,cantidad from public.orden_trabajo_items where material;
revoke all on public.materiales_orden from public,anon,authenticated,service_role;
grant select on public.materiales_orden to authenticated;
create trigger auditoria_correlativos after update on public.correlativos_internos for each row execute function privado.registrar_auditoria();
create trigger auditoria_cotizacion_items after insert or update or delete on public.cotizacion_items for each row execute function privado.registrar_auditoria();
create trigger auditoria_orden_items after insert on public.orden_trabajo_items for each row execute function privado.registrar_auditoria();

create function privado.proteger_cotizacion() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='DELETE' or old.estado in ('aprobada','rechazada','vencida','anulada') then raise exception 'Documento inmutable: crear revisión'; end if;
 return new;
end $$;
create trigger proteger_cotizacion before update or delete on public.cotizaciones for each row execute function privado.proteger_cotizacion();
create function privado.proteger_cotizacion_item() returns trigger language plpgsql set search_path='' as $$
declare doc uuid;
begin
 if tg_op='INSERT' then doc:=new.cotizacion_id; else doc:=old.cotizacion_id; end if;
 perform 1 from public.cotizaciones where id=doc and estado='borrador' for update;
 if not found then raise exception 'Ítems inmutables'; end if;
 if tg_op='UPDATE' and new.cotizacion_id<>old.cotizacion_id then raise exception 'No se permite trasladar ítems'; end if;
 return case when tg_op='DELETE' then old else new end;
end $$;
create trigger proteger_cotizacion_item before insert or update or delete on public.cotizacion_items for each row execute function privado.proteger_cotizacion_item();
create function privado.historial_cotizacion() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
 insert into public.cotizacion_historial(cotizacion_id,estado_nuevo,actor_id,motivo) values(new.id,new.estado,auth.uid(),'Creación');
 elsif old.estado is distinct from new.estado then
 insert into public.cotizacion_historial(cotizacion_id,estado_anterior,estado_nuevo,actor_id,motivo) values(new.id,old.estado,new.estado,auth.uid(),coalesce(nullif(current_setting('sefting.motivo_cotizacion',true),''),'Transición'));
 end if;
 return new;
end $$;
create trigger historial_cotizacion after insert or update on public.cotizaciones for each row execute function privado.historial_cotizacion();

create function public.guardar_cotizacion_erp(p jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare rol text; v public.visitas; c public.cotizaciones; cfg public.configuracion_erp; pr public.productos; item jsonb;
 doc uuid; padre uuid; rev integer; qty numeric; pct numeric; bruto numeric; rebaja numeric; neto numeric; impuesto numeric;
 s numeric:=0; d numeric:=0; i numeric:=0; maxpct numeric:=0; limite numeric; fecha date;
begin
 rol:=coalesce(privado.rol_sistema(),'');
 if rol not in ('admin','vendedor') then raise exception 'Operación no autorizada'; end if;
 select * into strict v from public.visitas where id=(p->>'visita_id')::uuid for update;
 if v.estado not in ('ingresado','cotizado','aprobado') then raise exception 'Visita cerrada para cotizaciones'; end if;
 select * into strict cfg from public.configuracion_erp where clave='principal';
 fecha:=coalesce(nullif(p->>'vigente_hasta','')::date,(now() at time zone 'America/Lima')::date+cfg.vigencia_dias);
 if fecha<(now() at time zone 'America/Lima')::date or fecha>(now() at time zone 'America/Lima')::date+365
 or coalesce(length(trim(p->>'descripcion')),0) not between 2 and 1000
 or jsonb_typeof(p->'items') is distinct from 'array' or jsonb_array_length(p->'items') not between 1 and 100
 then raise exception 'Cotización inválida'; end if;
 if nullif(p->>'id','') is not null then
 select * into c from public.cotizaciones where id=(p->>'id')::uuid and visita_id=v.id for update;
    if not found or c.estado<>'borrador' or c.vigente_hasta<(now() at time zone 'America/Lima')::date then raise exception 'Documento inmutable: crear revisión' using errcode='P0001'; end if;
 doc:=c.id;
 update public.cotizaciones set descripcion=trim(p->>'descripcion'),vigente_hasta=fecha,tasa_igv=cfg.tasa_igv,precio_incluye_igv=cfg.precio_incluye_igv,autor_id=auth.uid(),descuento_autorizado_por=null where id=doc;
 delete from public.cotizacion_items where cotizacion_id=doc;
 else
 select coalesce(max(revision),0)+1 into rev from public.cotizaciones where visita_id=v.id;
 if rev>1 then
 select id into padre from public.cotizaciones where visita_id=v.id and revision=rev-1;
 if exists(select 1 from public.cotizaciones where id=padre and estado='borrador') then raise exception 'Editar el borrador existente'; end if;
 if nullif(p->>'padre_id','')::uuid is distinct from padre then raise exception 'La revisión debe partir de la última cotización'; end if;
 end if;
 insert into public.cotizaciones(visita_id,vehiculo_id,cliente_id,descripcion,subtotal,igv,total,tasa_igv,precio_incluye_igv,revision,cotizacion_padre_id,vigente_hasta,autor_id)
 values(v.id,v.vehiculo_id,v.cliente_id,trim(p->>'descripcion'),0,0,0,cfg.tasa_igv,cfg.precio_incluye_igv,rev,padre,fecha,auth.uid()) returning id into doc;
 end if;
 for item in select value from jsonb_array_elements(p->'items') loop
 select * into pr from public.productos where id=(item->>'producto_id')::uuid and activo;
 if not found then raise exception 'Producto inactivo o inexistente'; end if;
 qty:=(item->>'cantidad')::numeric; pct:=coalesce((item->>'descuento_pct')::numeric,0);
 if pr.precio_minorista is null or qty is null or qty<=0 or qty<>round(qty,4) or pct not between 0 and 100 or pct<>round(pct,2) then raise exception 'Ítem inválido'; end if;
 bruto:=round(qty*pr.precio_minorista,2); rebaja:=round(bruto*pct/100,2); neto:=bruto-rebaja;
 if pr.afecto_igv and cfg.precio_incluye_igv then
  impuesto:=neto-round(neto/(1+cfg.tasa_igv/100),2); neto:=neto-impuesto;
 else impuesto:=case when pr.afecto_igv then round(neto*cfg.tasa_igv/100,2) else 0 end; end if;
 insert into public.cotizacion_items(cotizacion_id,producto_id,nombre,unidad,cantidad,precio_unitario,descuento_pct,afecto_igv,material,subtotal,descuento,igv,total)
 values(doc,pr.id,pr.nombre,pr.unidad,qty,pr.precio_minorista,pct,pr.afecto_igv,pr.controla_stock,neto,rebaja,impuesto,neto+impuesto);
 s:=s+neto;d:=d+rebaja;i:=i+impuesto;maxpct:=greatest(maxpct,pct);
 end loop;
 select least(cfg.max_descuento_vendedor,max_descuento) into limite from public.perfiles where id=auth.uid();
 update public.cotizaciones set subtotal=s,descuento_total=d,igv=i,total=s+i,requiere_admin=(rol='vendedor' and maxpct>limite) where id=doc;
 return doc;
end $$;
-- Non-destructive annulment: never mutate an approved quotation.
create table public.cotizacion_anulaciones (
 id uuid primary key default gen_random_uuid(),cotizacion_id uuid not null unique references public.cotizaciones(id),
 motivo text not null check(length(trim(motivo)) between 2 and 500),
 actor_id uuid not null references public.perfiles(id),fecha timestamptz not null default now()
);
alter table public.cotizacion_anulaciones enable row level security;
revoke all on public.cotizacion_anulaciones from public,anon,authenticated,service_role;
grant select on public.cotizacion_anulaciones to authenticated;
create policy cotizacion_anulaciones_lectura on public.cotizacion_anulaciones for select to authenticated using ((select privado.rol_sistema()) in ('admin','vendedor','caja'));
create trigger auditoria_cotizacion_anulaciones after insert on public.cotizacion_anulaciones for each row execute function privado.registrar_auditoria();
create function public.anular_cotizacion_erp(documento uuid,motivo text) returns void
language plpgsql security definer set search_path='' as $$
declare c public.cotizaciones; v public.visitas;
begin
 if coalesce(privado.rol_sistema(),'')<>'admin' or coalesce(length(trim(motivo)),0) not between 2 and 500 then raise exception 'Autorización y motivo requeridos'; end if;
 select * into strict v from public.visitas where id=(select visita_id from public.cotizaciones where id=documento) for update;
 select * into c from public.cotizaciones where id=documento for update;
 if not found or c.estado not in ('enviada','aprobada') or (c.estado='enviada' and c.vigente_hasta<(now() at time zone 'America/Lima')::date) then raise exception 'Transición inválida'; end if;
 if exists(select 1 from public.cotizacion_anulaciones where cotizacion_id=c.id) then raise exception 'Documento ya anulado'; end if;
 if exists(select 1 from public.ordenes_trabajo where visita_id=v.id) then raise exception 'Orden existente: requiere futura reversión transaccional'; end if;
 insert into public.cotizacion_anulaciones(cotizacion_id,motivo,actor_id) values(documento,trim(motivo),auth.uid());
 insert into public.cotizacion_historial(cotizacion_id,estado_anterior,estado_nuevo,actor_id,motivo) values(documento,c.estado,'anulada',auth.uid(),trim(motivo));
end $$;
revoke all on function public.anular_cotizacion_erp(uuid,text) from public,anon;
grant execute on function public.anular_cotizacion_erp(uuid,text) to authenticated;
create function privado.proteger_producto_erp() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='DELETE' then raise exception 'Inactivar el producto; no eliminar'; end if;
 if (old.tipo is distinct from new.tipo or old.controla_stock is distinct from new.controla_stock)
 and (exists(select 1 from public.movimientos_kardex where producto_id=old.id) or exists(select 1 from public.cotizacion_items where producto_id=old.id))
 then raise exception 'El tipo de un producto con historial es inmutable'; end if;
 return new;
end $$;
create trigger proteger_producto_erp before update or delete on public.productos for each row execute function privado.proteger_producto_erp();
revoke all on function privado.proteger_producto_erp() from public,anon,authenticated;

-- Materialize expiry when an authorized commercial user consults a quote.
-- Lock visits first, in stable order, to match every quotation transition.
create function public.actualizar_vencimientos_erp(p_visita uuid default null,p_documento uuid default null) returns integer
language plpgsql security definer set search_path='' as $vence$
declare v uuid; n integer; total integer:=0;
begin
 if coalesce(privado.rol_sistema(),'') not in ('admin','vendedor','caja') then raise exception 'Operación no autorizada'; end if;
 for v in select distinct c.visita_id from public.cotizaciones c
 where c.estado in ('borrador','enviada') and c.vigente_hasta<(now() at time zone 'America/Lima')::date
 and (p_visita is null or c.visita_id=p_visita) and (p_documento is null or c.id=p_documento)
 and not exists(select 1 from public.cotizacion_anulaciones a where a.cotizacion_id=c.id)
 order by c.visita_id loop
  perform 1 from public.visitas where id=v for update;
  perform set_config('sefting.motivo_cotizacion','Vigencia expirada (consulta)',true);
  update public.cotizaciones c set estado='vencida' where c.visita_id=v
   and c.estado in ('borrador','enviada') and c.vigente_hasta<(now() at time zone 'America/Lima')::date
   and (p_documento is null or c.id=p_documento)
   and not exists(select 1 from public.cotizacion_anulaciones a where a.cotizacion_id=c.id);
  get diagnostics n=row_count;total:=total+n;
 end loop;
 perform set_config('sefting.motivo_cotizacion','',true);
 return total;
end $vence$;
revoke all on function public.actualizar_vencimientos_erp(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.actualizar_vencimientos_erp(uuid,uuid) to authenticated;

create function public.estado_cotizacion_erp(documento uuid,accion text,motivo text default '') returns void
language plpgsql security definer set search_path='' as $$
declare c public.cotizaciones; v public.visitas; rol text; limite numeric; exceso boolean;
begin
 rol:=coalesce(privado.rol_sistema(),'');
 if rol not in ('admin','vendedor') then raise exception 'Operación no autorizada'; end if;
 select * into strict v from public.visitas where id=(select visita_id from public.cotizaciones where id=documento) for update;
 select * into strict c from public.cotizaciones where id=documento for update;
 if v.estado not in ('ingresado','cotizado','aprobado') or exists(select 1 from public.cotizacion_anulaciones where cotizacion_id=c.id) then raise exception 'Visita o documento no editable'; end if;
 if accion<>'vencer' and c.estado in ('borrador','enviada') and c.vigente_hasta<(now() at time zone 'America/Lima')::date then raise exception 'Cotización vencida'; end if;
 if accion='autorizar_descuento' and rol='admin' and c.estado='borrador' then
 update public.cotizaciones set descuento_autorizado_por=auth.uid() where id=c.id; return;
 end if;
 if accion='vencer' and c.estado in ('borrador','enviada') and c.vigente_hasta<(now() at time zone 'America/Lima')::date then
 update public.cotizaciones set estado='vencida' where id=c.id; return;
 end if;
 if accion='rechazar' and c.estado='enviada' then
 if coalesce(length(trim(motivo)),0) not between 2 and 500 then raise exception 'Motivo requerido'; end if;
 perform set_config('sefting.motivo_cotizacion',trim(motivo),true);
 update public.cotizaciones set estado='rechazada' where id=c.id;
 perform set_config('sefting.motivo_cotizacion','',true); return; end if;
 if accion='enviar' and c.estado='borrador' then
 if c.vigente_hasta<(now() at time zone 'America/Lima')::date then raise exception 'Cotización vencida'; end if;
 select least(cfg.max_descuento_vendedor,p.max_descuento) into limite from public.configuracion_erp cfg join public.perfiles p on p.id=c.autor_id where cfg.clave='principal';
 exceso:=c.requiere_admin or exists(select 1 from public.cotizacion_items where cotizacion_id=c.id and descuento_pct>coalesce(limite,0));
 if rol='vendedor' and exceso and c.descuento_autorizado_por is null then raise exception 'Requiere aprobación administrativa'; end if;
 update public.cotizaciones set estado='enviada',correlativo=privado.siguiente_correlativo('cotizacion'),
 descuento_autorizado_por=case when rol='admin' then auth.uid() else descuento_autorizado_por end where id=c.id;
 update public.visitas set estado='cotizado' where id=v.id and estado='ingresado'; return;
 end if;
 if accion='aprobar' and c.estado='enviada' and c.vigente_hasta>=(now() at time zone 'America/Lima')::date then
 update public.cotizaciones set estado='aprobada' where id=c.id;
 update public.visitas set estado='aprobado' where id=v.id; return;
 end if;
 raise exception 'Transición inválida';
end $$;
create function public.convertir_cotizacion_orden(documento uuid,mecanico uuid,instrucciones text,garantia integer) returns uuid
language plpgsql security definer set search_path='' as $$
declare c public.cotizaciones; v public.visitas; resultado uuid;
begin
 if coalesce(privado.rol_sistema(),'') not in ('admin','vendedor') then raise exception 'Operación no autorizada'; end if;
 select * into strict v from public.visitas where id=(select visita_id from public.cotizaciones where id=documento) for update;
 select id into resultado from public.ordenes_trabajo where cotizacion_id=documento;
 if resultado is not null then return resultado; end if;
 select * into strict c from public.cotizaciones where id=documento and estado='aprobada';
 if exists(select 1 from public.cotizacion_anulaciones where cotizacion_id=c.id) then raise exception 'Cotización anulada'; end if;
 if v.estado<>'aprobado' or exists(select 1 from public.cotizaciones x where x.visita_id=v.id and x.revision>c.revision) or coalesce(length(trim(instrucciones)),0) not between 2 and 1000 or garantia is null or garantia not between 0 and 3650
 or not exists(select 1 from public.perfiles where id=mecanico and activo and rol='mecanico')
 then raise exception 'Orden inválida'; end if;
 insert into public.ordenes_trabajo(visita_id,vehiculo_id,cliente_id,operador_id,descripcion,placa,garantia_dias,cotizacion_id,correlativo)
 select v.id,v.vehiculo_id,v.cliente_id,mecanico,trim(instrucciones),x.placa,garantia,c.id,privado.siguiente_correlativo('orden')
 from public.vehiculos x where x.id=v.vehiculo_id returning id into resultado;
 insert into public.orden_trabajo_items(orden_id,producto_id,nombre,unidad,cantidad,material)
 select resultado,i.producto_id,i.nombre,i.unidad,i.cantidad,i.material from public.cotizacion_items i where i.cotizacion_id=c.id;
 update public.visitas set operador_id=mecanico,estado='asignado' where id=v.id;
 return resultado;
end $$;
revoke all on function public.configurar_correlativo_erp(text,text,integer),public.guardar_cotizacion_erp(jsonb),public.estado_cotizacion_erp(uuid,text,text),public.convertir_cotizacion_orden(uuid,uuid,text,integer) from public,anon;
grant execute on function public.configurar_correlativo_erp(text,text,integer),public.guardar_cotizacion_erp(jsonb),public.estado_cotizacion_erp(uuid,text,text),public.convertir_cotizacion_orden(uuid,uuid,text,integer) to authenticated;
revoke all on function privado.proteger_cotizacion(),privado.proteger_cotizacion_item(),privado.historial_cotizacion() from public,anon,authenticated;
create or replace function public.avanzar_visita(p jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare visita public.visitas; rol text; siguiente text; km integer; asignado uuid; garantia integer;
begin
 rol:=coalesce(privado.rol_sistema(),'');
 if rol not in ('admin','vendedor','mecanico') then raise exception 'Operación no autorizada'; end if;
 select * into strict visita from public.visitas where id=(p->>'id')::uuid for update;
 siguiente:=p->>'estado';
 if rol='mecanico' and (visita.operador_id is distinct from auth.uid() or siguiente is distinct from 'listo') then raise exception 'Operación no autorizada'; end if;
 if siguiente='listo' and visita.estado='en_proceso' then
  if not exists(select 1 from public.ordenes_trabajo where visita_id=visita.id and iniciada_en is not null and cancelada_en is null) then raise exception 'Inicia el trabajo antes de marcarlo listo'; end if;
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

