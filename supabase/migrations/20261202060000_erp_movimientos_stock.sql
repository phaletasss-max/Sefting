-- ERP phase 2 / first increment: operational stock documents. No historical rewrites.
begin;
alter table public.movimientos_kardex drop constraint movimientos_kardex_tipo_check;
alter table public.movimientos_kardex add constraint movimientos_kardex_tipo_check check(tipo in ('apertura','ajuste','entrada','salida','transferencia_salida','transferencia_entrada','reversion'));
create table public.documentos_stock (
 id uuid primary key default gen_random_uuid(),
 solicitud uuid not null unique,
 tipo text not null check(tipo in ('entrada','salida','transferencia','reversion')),
 origen_id uuid not null references public.existencias(id),
 destino_id uuid references public.almacenes(id),
 cantidad numeric(16,4) not null check(cantidad>0),
 motivo text not null check(length(trim(motivo)) between 2 and 500),
 revierte_id uuid unique references public.documentos_stock(id),
 actor_id uuid not null references public.perfiles(id),
 fecha timestamptz not null default now(),
 check((tipo='transferencia')=(destino_id is not null)),
 check((tipo='reversion')=(revierte_id is not null))
);
alter table public.movimientos_kardex add column documento_stock_id uuid references public.documentos_stock(id);
create index kardex_documento_stock_idx on public.movimientos_kardex(documento_stock_id);
alter table public.documentos_stock enable row level security;
revoke all on public.documentos_stock from public,anon,authenticated,service_role;
grant select on public.documentos_stock to authenticated;
create policy documentos_stock_admin on public.documentos_stock for select to authenticated using ((select privado.rol_sistema())='admin');
create trigger auditoria_documentos_stock after insert on public.documentos_stock for each row execute function privado.registrar_auditoria();
create trigger documentos_stock_inmutables before update or delete on public.documentos_stock for each row execute function privado.kardex_inmutable();

-- Shared lock matches the legacy importer and adjustment RPC. Never expose this helper.
create function privado.aplicar_movimiento_stock(eid uuid, variacion numeric, clase text, doc uuid, razon text) returns uuid
language plpgsql security definer set search_path='' as $f2$
declare e public.existencias; p public.productos; a public.almacenes; saldo numeric; mid uuid;
begin
 select * into strict e from public.existencias where id=eid for update;
 select * into strict p from public.productos where legacy_id=e.producto_legacy_id for update;
 select * into strict a from public.almacenes where legacy_id=e.almacen_legacy_id;
 if not p.controla_stock or (not p.activo and clase<>'reversion') or not a.activo then raise exception 'Producto o almacén no habilitado'; end if;
 if variacion is null or variacion=0 or variacion<>round(variacion,4) then raise exception 'Cantidad inválida'; end if;
 saldo:=e.fisico+variacion;
 if saldo<0 and not (select stock_negativo from public.configuracion_erp where clave='principal') then raise exception 'Stock negativo bloqueado'; end if;
 perform set_config('sefting.movimiento_autorizado','on',true);
 update public.existencias set fisico=saldo where id=e.id;
 perform set_config('sefting.movimiento_autorizado','off',true);
 insert into public.movimientos_kardex(existencia_id,producto_id,almacen_id,tipo,cantidad,saldo_antes,saldo_despues,motivo,actor_id,documento_stock_id)
 values(e.id,p.id,a.id,clase,variacion,e.fisico,saldo,razon,auth.uid(),doc) returning id into mid;
 return mid;
end $f2$;
revoke all on function privado.aplicar_movimiento_stock(uuid,numeric,text,uuid,text) from public,anon,authenticated,service_role;

create function public.registrar_documento_stock(p_solicitud uuid,p_tipo text,p_origen uuid,p_destino uuid,p_cantidad numeric,p_motivo text) returns uuid
language plpgsql security definer set search_path='' as $f2$
declare existente public.documentos_stock; e public.existencias; a public.almacenes; pid uuid; destino uuid; doc uuid;
begin
 if coalesce(privado.rol_sistema(),'')<>'admin' then raise exception 'Operación no autorizada'; end if;
 if p_solicitud is null or p_origen is null or p_tipo is null or p_tipo not in ('entrada','salida','transferencia')
 or p_cantidad is null or p_cantidad<=0 or p_cantidad<>round(p_cantidad,4) or p_cantidad>=1000000000000
 or coalesce(length(trim(p_motivo)),0) not between 2 and 500 or ((p_tipo='transferencia')<>(p_destino is not null))
 then raise exception 'Documento de stock inválido'; end if;
 perform pg_catalog.pg_advisory_xact_lock(202611300002);
 select * into existente from public.documentos_stock where solicitud=p_solicitud;
 if found then
  if existente.tipo is distinct from p_tipo or existente.origen_id is distinct from p_origen or existente.destino_id is distinct from p_destino or existente.cantidad is distinct from p_cantidad or existente.motivo is distinct from trim(p_motivo) then raise exception 'Solicitud reutilizada con datos distintos'; end if;
  return existente.id;
 end if;
 if not (select apertura_legacy_cerrada from public.configuracion_erp where clave='principal') then raise exception 'Conciliar y cerrar apertura histórica primero'; end if;
 select * into e from public.existencias where id=p_origen for update;
 if not found then raise exception 'Saldo de origen inexistente'; end if;
 if p_tipo='transferencia' then
  select * into a from public.almacenes where id=p_destino and activo;
  if not found or a.legacy_id=e.almacen_legacy_id then raise exception 'Almacén destino inválido'; end if;
  -- Historical duplicate balances must be reconciled, not selected arbitrarily.
  if (select count(*) from public.existencias where producto_legacy_id=e.producto_legacy_id and almacen_legacy_id=a.legacy_id)>1 then raise exception 'Saldos duplicados: conciliar destino'; end if;
  select id into destino from public.existencias where producto_legacy_id=e.producto_legacy_id and almacen_legacy_id=a.legacy_id for update;
  if not found then
   select id into strict pid from public.productos where legacy_id=e.producto_legacy_id and activo and controla_stock;
   perform set_config('sefting.movimiento_autorizado','on',true);
   insert into public.existencias(legacy_id,producto_legacy_id,almacen_legacy_id,fisico) values('erp-'||gen_random_uuid(),e.producto_legacy_id,a.legacy_id,0) returning id into destino;
   perform set_config('sefting.movimiento_autorizado','off',true);
   insert into public.movimientos_kardex(existencia_id,producto_id,almacen_id,tipo,cantidad,saldo_antes,saldo_despues,motivo,actor_id)
   values(destino,pid,a.id,'apertura',0,0,0,'Alta de saldo por transferencia',auth.uid());
  end if;
 end if;
 insert into public.documentos_stock(solicitud,tipo,origen_id,destino_id,cantidad,motivo,actor_id)
 values(p_solicitud,p_tipo,p_origen,p_destino,p_cantidad,trim(p_motivo),auth.uid()) returning id into doc;
 if p_tipo='transferencia' then
  perform privado.aplicar_movimiento_stock(p_origen,-p_cantidad,'transferencia_salida',doc,trim(p_motivo));
  perform privado.aplicar_movimiento_stock(destino,p_cantidad,'transferencia_entrada',doc,trim(p_motivo));
 else
  perform privado.aplicar_movimiento_stock(p_origen,case when p_tipo='entrada' then p_cantidad else -p_cantidad end,p_tipo,doc,trim(p_motivo));
 end if;
 return doc;
end $f2$;

create function public.revertir_documento_stock(p_documento uuid,p_solicitud uuid,p_motivo text) returns uuid
language plpgsql security definer set search_path='' as $f2$
declare original public.documentos_stock; previo public.documentos_stock; m public.movimientos_kardex; doc uuid;
begin
 if coalesce(privado.rol_sistema(),'')<>'admin' then raise exception 'Operación no autorizada'; end if;
 if p_documento is null or p_solicitud is null or coalesce(length(trim(p_motivo)),0) not between 2 and 500 then raise exception 'Reversión inválida'; end if;
 perform pg_catalog.pg_advisory_xact_lock(202611300002);
 select * into previo from public.documentos_stock where solicitud=p_solicitud;
 if found then
  if previo.revierte_id is distinct from p_documento or previo.motivo is distinct from trim(p_motivo) then raise exception 'Solicitud reutilizada con datos distintos'; end if;
  return previo.id;
 end if;
 select * into original from public.documentos_stock where id=p_documento;
 if not found or original.tipo='reversion' then raise exception 'Documento no reversible'; end if;
 if exists(select 1 from public.documentos_stock where revierte_id=p_documento) then raise exception 'Documento ya revertido'; end if;
 insert into public.documentos_stock(solicitud,tipo,origen_id,cantidad,motivo,revierte_id,actor_id)
 values(p_solicitud,'reversion',original.origen_id,original.cantidad,trim(p_motivo),original.id,auth.uid()) returning id into doc;
 for m in select * from public.movimientos_kardex where documento_stock_id=original.id order by cantidad desc,id loop
  perform privado.aplicar_movimiento_stock(m.existencia_id,-m.cantidad,'reversion',doc,trim(p_motivo));
 end loop;
 return doc;
end $f2$;

create function public.guardar_almacen_erp(p_id uuid,p_nombre text,p_activo boolean) returns uuid
language plpgsql security definer set search_path='' as $f2$
declare aid uuid;
begin
 if coalesce(privado.rol_sistema(),'')<>'admin' then raise exception 'Operación no autorizada'; end if;
 if coalesce(length(trim(p_nombre)),0) not between 2 and 100 or p_activo is null then raise exception 'Almacén inválido'; end if;
 perform pg_catalog.pg_advisory_xact_lock(202611300002);
 if exists(select 1 from public.almacenes where lower(nombre)=lower(trim(p_nombre)) and id is distinct from p_id) then raise exception 'Nombre de almacén duplicado'; end if;
 if p_id is null then
  insert into public.almacenes(legacy_id,nombre,activo) values('erp-'||gen_random_uuid(),trim(p_nombre),p_activo) returning id into aid;
 else
  if not p_activo and exists(select 1 from public.almacenes a where a.id=p_id and (a.predeterminado or exists(select 1 from public.existencias e where e.almacen_legacy_id=a.legacy_id and e.fisico<>0))) then raise exception 'Almacén principal o con saldo: no se puede inactivar'; end if;
  update public.almacenes set nombre=trim(p_nombre),activo=p_activo where id=p_id returning id into aid;
  if not found then raise exception 'Almacén inexistente'; end if;
 end if;
 return aid;
end $f2$;

create function public.consultar_kardex_erp(p_producto uuid default null,p_almacen uuid default null,p_pagina integer default 1)
returns table(id uuid,fecha timestamptz,codigo text,nombre text,almacen text,tipo text,cantidad numeric,saldo_antes numeric,saldo_despues numeric,motivo text,documento_stock_id uuid,actor_id uuid)
language sql stable security definer set search_path='' as $f2$
 select k.id,k.fecha,p.codigo,p.nombre,a.nombre,k.tipo,k.cantidad,k.saldo_antes,k.saldo_despues,k.motivo,k.documento_stock_id,k.actor_id
 from public.movimientos_kardex k join public.productos p on p.id=k.producto_id join public.almacenes a on a.id=k.almacen_id
 where privado.rol_sistema()='admin' and p_pagina between 1 and 10000 and (p_producto is null or k.producto_id=p_producto) and (p_almacen is null or k.almacen_id=p_almacen)
 order by k.fecha desc,k.id desc limit 51 offset ((greatest(1,least(p_pagina,10000))-1)::bigint*50)
$f2$;
revoke all on function public.registrar_documento_stock(uuid,text,uuid,uuid,numeric,text),public.revertir_documento_stock(uuid,uuid,text),public.guardar_almacen_erp(uuid,text,boolean),public.consultar_kardex_erp(uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.registrar_documento_stock(uuid,text,uuid,uuid,numeric,text),public.revertir_documento_stock(uuid,uuid,text),public.guardar_almacen_erp(uuid,text,boolean),public.consultar_kardex_erp(uuid,uuid,integer) to authenticated;
commit;
