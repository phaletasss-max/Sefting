-- Explicit opt-in: no retroactive or automatic consumption until administration enables it.
begin;
alter table public.movimientos_kardex drop constraint movimientos_kardex_tipo_check;
alter table public.movimientos_kardex add constraint movimientos_kardex_tipo_check check(tipo in ('apertura','ajuste','entrada','salida','transferencia_salida','transferencia_entrada','reversion','consumo_orden','reversion_consumo'));
create unique index kardex_consumo_orden_unico on public.movimientos_kardex(orden_id,existencia_id,tipo) where tipo in ('consumo_orden','reversion_consumo');
create table public.configuracion_consumo_erp (
 id uuid primary key default gen_random_uuid(), clave text not null unique default 'principal' check(clave='principal'),
 activo boolean not null default false, almacen_id uuid references public.almacenes(id),
 check(not activo or almacen_id is not null)
);
insert into public.configuracion_consumo_erp default values;
create table public.consumos_orden (
 id uuid primary key default gen_random_uuid(), orden_id uuid not null unique references public.ordenes_trabajo(id),
 almacen_id uuid not null references public.almacenes(id), actor_id uuid not null references public.perfiles(id), fecha timestamptz not null default now()
);
create table public.reversiones_consumo_orden (
 id uuid primary key default gen_random_uuid(), consumo_id uuid not null unique references public.consumos_orden(id),
 actor_id uuid not null references public.perfiles(id), motivo text not null check(length(trim(motivo)) between 2 and 500), fecha timestamptz not null default now()
);
do $f2$ declare t text; begin
 foreach t in array array['configuracion_consumo_erp','consumos_orden','reversiones_consumo_orden'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create policy solo_admin on public.%I for select to authenticated using ((select privado.rol_sistema())=''admin'')',t);
 execute format('create trigger auditoria_f2 after insert or update on public.%I for each row execute function privado.registrar_auditoria()',t);
 end loop;
end $f2$;
create trigger consumo_inmutable before update or delete on public.consumos_orden for each row execute function privado.kardex_inmutable();
create trigger reversion_consumo_inmutable before update or delete on public.reversiones_consumo_orden for each row execute function privado.kardex_inmutable();
create function public.configurar_consumo_orden_erp(p_activo boolean,p_almacen uuid) returns void
language plpgsql security definer set search_path='' as $f2$
begin
 if coalesce(privado.rol_sistema(),'')<>'admin' then raise exception 'Operación no autorizada'; end if;
 if p_activo is null or (p_activo and p_almacen is null) or (p_almacen is not null and not exists(select 1 from public.almacenes where id=p_almacen and activo)) then raise exception 'Almacén de consumo inválido'; end if;
 perform pg_catalog.pg_advisory_xact_lock(202611300002);
 update public.configuracion_consumo_erp set activo=p_activo,almacen_id=p_almacen where clave='principal';
end $f2$;
create function privado.movimiento_consumo_orden(eid uuid,variacion numeric,clase text,orden uuid,motivo text) returns void
language plpgsql security definer set search_path='' as $f2$
declare e public.existencias; p public.productos; a public.almacenes; saldo numeric;
begin
 select * into strict e from public.existencias where id=eid for update;
 select * into strict p from public.productos where legacy_id=e.producto_legacy_id for update;
 select * into strict a from public.almacenes where legacy_id=e.almacen_legacy_id;
 if not p.controla_stock or (clase='consumo_orden' and not p.activo) or not a.activo then raise exception 'Material o almacén no habilitado'; end if;
 saldo:=e.fisico+variacion;
 if saldo<0 then raise exception 'Stock insuficiente para la orden'; end if;
 perform set_config('sefting.movimiento_autorizado','on',true);
 update public.existencias set fisico=saldo where id=e.id;
 perform set_config('sefting.movimiento_autorizado','off',true);
 insert into public.movimientos_kardex(existencia_id,producto_id,almacen_id,tipo,cantidad,saldo_antes,saldo_despues,motivo,actor_id,orden_id)
 values(e.id,p.id,a.id,clase,variacion,e.fisico,saldo,motivo,auth.uid(),orden);
end $f2$;
-- AFTER update preserves all phase 1 validations. Failure rolls back both start and stock.
create function privado.consumir_al_iniciar_orden() returns trigger
language plpgsql security definer set search_path='' as $f2$
declare cfg public.configuracion_consumo_erp; mat record; eid uuid; warehouse text;
begin
 if old.iniciada_en is not null or new.iniciada_en is null then return new; end if;
 perform pg_catalog.pg_advisory_xact_lock(202611300002);
 select * into strict cfg from public.configuracion_consumo_erp where clave='principal';
 if not cfg.activo then return new; end if;
 if not exists(select 1 from public.orden_trabajo_items where orden_id=new.id and material) then return new; end if;
 if not (select apertura_legacy_cerrada from public.configuracion_erp where clave='principal') then raise exception 'Conciliar y cerrar apertura histórica primero'; end if;
 select legacy_id into warehouse from public.almacenes where id=cfg.almacen_id and activo;
 if not found then raise exception 'Almacén de consumo inválido'; end if;
 if exists(select 1 from public.consumos_orden where orden_id=new.id) then raise exception 'Orden con consumo previo'; end if;
 insert into public.consumos_orden(orden_id,almacen_id,actor_id) values(new.id,cfg.almacen_id,auth.uid());
 for mat in select producto_id,sum(cantidad) cantidad from public.orden_trabajo_items where orden_id=new.id and material group by producto_id order by producto_id loop
  if (select count(*) from public.existencias e join public.productos p on p.legacy_id=e.producto_legacy_id where p.id=mat.producto_id and e.almacen_legacy_id=warehouse)<>1 then raise exception 'Material sin saldo único en almacén de consumo'; end if;
  select e.id into strict eid from public.existencias e join public.productos p on p.legacy_id=e.producto_legacy_id where p.id=mat.producto_id and e.almacen_legacy_id=warehouse;
  perform privado.movimiento_consumo_orden(eid,-mat.cantidad,'consumo_orden',new.id,'Consumo al iniciar orden');
 end loop;
 return new;
end $f2$;
create trigger consumir_al_iniciar_orden after update of iniciada_en on public.ordenes_trabajo for each row execute function privado.consumir_al_iniciar_orden();

-- Explicit administrator operation; does not relax the ordinary phase 1 cancel RPC.
create function public.revertir_y_cancelar_orden_erp(p_orden uuid,p_motivo text) returns uuid
language plpgsql security definer set search_path='' as $f2$
declare o public.ordenes_trabajo; v public.visitas; c public.consumos_orden; m public.movimientos_kardex; rid uuid;
begin
 if coalesce(privado.rol_sistema(),'')<>'admin' then raise exception 'Operación no autorizada'; end if;
 if p_orden is null or coalesce(length(trim(p_motivo)),0) not between 2 and 500 then raise exception 'Motivo obligatorio'; end if;
 select * into v from public.visitas where id=(select visita_id from public.ordenes_trabajo where id=p_orden) for update;
 if not found then raise exception 'Orden inexistente'; end if;
 select * into strict o from public.ordenes_trabajo where id=p_orden for update;
 perform pg_catalog.pg_advisory_xact_lock(202611300002);
 select * into c from public.consumos_orden where orden_id=p_orden;
 if not found then raise exception 'Orden sin consumo registrado'; end if;
 select id into rid from public.reversiones_consumo_orden where consumo_id=c.id;
 if found then
  if exists(select 1 from public.reversiones_consumo_orden where id=rid and motivo=trim(p_motivo)) then return rid; end if;
  raise exception 'Consumo ya revertido';
 end if;
 if o.cancelada_en is not null or v.estado<>'en_proceso' or o.finalizada is not null then raise exception 'Solo una orden en proceso puede revertirse y cancelarse'; end if;
 if exists(select 1 from public.movimientos_kardex where orden_id=o.id and tipo<>'consumo_orden') then raise exception 'Otros movimientos asociados: conciliación requerida'; end if;
 insert into public.reversiones_consumo_orden(consumo_id,actor_id,motivo) values(c.id,auth.uid(),trim(p_motivo)) returning id into rid;
 for m in select * from public.movimientos_kardex where orden_id=o.id and tipo='consumo_orden' order by existencia_id loop
  perform privado.movimiento_consumo_orden(m.existencia_id,-m.cantidad,'reversion_consumo',o.id,trim(p_motivo));
 end loop;
 update public.ordenes_trabajo set cancelada_en=now(),motivo_cancelacion=trim(p_motivo) where id=o.id;
 update public.visitas set estado='cancelado',salida=now() where id=v.id;
 return rid;
end $f2$;
revoke all on function privado.movimiento_consumo_orden(uuid,numeric,text,uuid,text),privado.consumir_al_iniciar_orden(),public.configurar_consumo_orden_erp(boolean,uuid),public.revertir_y_cancelar_orden_erp(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.configurar_consumo_orden_erp(boolean,uuid),public.revertir_y_cancelar_orden_erp(uuid,text) to authenticated;
commit;
