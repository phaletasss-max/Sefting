-- Average cost by physical balance. No retroactive rewriting of historical movements.
begin;
create table public.valor_existencias (
 id uuid primary key default gen_random_uuid(),
 existencia_id uuid not null unique references public.existencias(id),
 valor numeric(28,8) check(valor>=0),
 costo_promedio numeric(24,8) check(costo_promedio>=0),
 ultimo_movimiento uuid references public.movimientos_kardex(id) deferrable initially deferred,
 origen text not null check(origen in ('referencia_legacy','operativo','sin_conciliar')),
 check((valor is null)=(costo_promedio is null))
);
insert into public.valor_existencias(existencia_id,valor,costo_promedio,origen)
select e.id,case when p.controla_stock and e.fisico>=0 and c.costo is not null then e.fisico*c.costo end,
 case when p.controla_stock and e.fisico>=0 then c.costo end,
 case when p.controla_stock and e.fisico>=0 and c.costo is not null then 'referencia_legacy' else 'sin_conciliar' end
from public.existencias e join public.productos p on p.legacy_id=e.producto_legacy_id left join public.producto_costos c on c.id=p.id;
set constraints all immediate;
alter table public.movimientos_kardex add column costo_unitario_stock numeric(24,8),add column valor_movimiento numeric(28,8),add column valor_antes numeric(28,8),add column valor_despues numeric(28,8);
alter table public.documentos_stock add column costo_entrada numeric(16,4) check(costo_entrada>=0);
alter table public.valor_existencias enable row level security;
revoke all on public.valor_existencias from public,anon,authenticated,service_role;
grant select on public.valor_existencias to authenticated;
create policy valor_existencias_admin on public.valor_existencias for select to authenticated using ((select privado.rol_sistema())='admin');
create trigger auditoria_valor_existencias after insert or update on public.valor_existencias for each row execute function privado.registrar_auditoria();

-- The same transaction inserts a physical movement and its valuation. Unknown/negative
-- legacy balances stay explicitly unvalued, never treated as zero cost.
create function privado.valorar_movimiento_stock() returns trigger
language plpgsql security definer set search_path='' as $val$
declare v public.valor_existencias; d public.documentos_stock; original public.movimientos_kardex; c numeric; delta numeric; nuevo numeric; promedio numeric; v_origen text; controla boolean;
begin
 select controla_stock into strict controla from public.productos where id=new.producto_id;
 select * into v from public.valor_existencias where existencia_id=new.existencia_id for update;
 if not found then
  select costo into c from public.producto_costos where id=new.producto_id;
  insert into public.valor_existencias(existencia_id,valor,costo_promedio,origen)
  values(new.existencia_id,case when controla and new.saldo_antes>=0 and c is not null then round(new.saldo_antes*c,8) end,
   case when controla and new.saldo_antes>=0 then c end,case when controla and new.saldo_antes>=0 and c is not null then 'referencia_legacy' else 'sin_conciliar' end)
  returning * into v;
 end if;
 if new.documento_stock_id is not null then select * into strict d from public.documentos_stock where id=new.documento_stock_id; end if;
 new.valor_antes:=v.valor;
 if new.tipo='reversion_consumo' then
  select * into strict original from public.movimientos_kardex where orden_id=new.orden_id and existencia_id=new.existencia_id and tipo='consumo_orden';
  if v.ultimo_movimiento is distinct from original.id then raise exception 'Reversión valorizada: existen movimientos posteriores; conciliación requerida'; end if;
  delta:=-original.valor_movimiento;c:=original.costo_unitario_stock;
 elsif new.tipo='reversion' and d.revierte_id is not null then
  select * into strict original from public.movimientos_kardex where documento_stock_id=d.revierte_id and existencia_id=new.existencia_id;
  if v.ultimo_movimiento is distinct from original.id then raise exception 'Reversión valorizada: existen movimientos posteriores; conciliación requerida'; end if;
  delta:=-original.valor_movimiento;c:=original.costo_unitario_stock;
 elsif new.tipo='transferencia_entrada' then
  select -valor_movimiento,costo_unitario_stock into strict delta,c from public.movimientos_kardex where documento_stock_id=d.id and tipo='transferencia_salida';
 elsif new.tipo='entrada' then
  c:=d.costo_entrada;
  if c is null then raise exception 'Costo de entrada obligatorio'; end if;
  delta:=round(new.cantidad*c,8);
 elsif new.saldo_antes=0 and new.cantidad>0 and v.valor is not null then
  c:=v.costo_promedio;delta:=round(new.cantidad*c,8);
 else
  c:=case when new.saldo_antes>0 then v.valor/new.saldo_antes else v.costo_promedio end;
  delta:=case when new.saldo_despues=0 and new.cantidad<0 then -v.valor else round(new.cantidad*c,8) end;
 end if;
 if (new.documento_stock_id is not null or new.tipo in ('consumo_orden','reversion_consumo')) and
 (new.saldo_antes<0 or new.saldo_despues<0 or (v.valor is null and new.saldo_antes<>0) or delta is null) then
 raise exception 'Saldo sin costo conciliado o negativo: conciliación requerida';
 end if;
 if not controla or new.saldo_antes<0 or new.saldo_despues<0 or (v.valor is null and new.saldo_antes<>0) or delta is null then
  nuevo:=null;promedio:=null;delta:=null;c:=null;v_origen:='sin_conciliar';
 else
  nuevo:=round(coalesce(v.valor,0)+delta,8);
  if nuevo<0 or (new.saldo_despues=0 and nuevo<>0) then raise exception 'Valorización inconsistente: conciliación requerida'; end if;
  promedio:=case when new.saldo_despues=0 then coalesce(c,v.costo_promedio) else round(nuevo/new.saldo_despues,8) end;
  v_origen:=case
 when new.tipo='apertura' then v.origen
 when new.tipo='entrada' and new.saldo_antes=0 then 'operativo'
 when new.tipo='transferencia_entrada' and exists(select 1 from public.movimientos_kardex k join public.valor_existencias s on s.existencia_id=k.existencia_id where k.documento_stock_id=d.id and k.tipo='transferencia_salida' and s.origen='referencia_legacy') then 'referencia_legacy'
 when v.origen='referencia_legacy' then 'referencia_legacy'
 else 'operativo' end;
 end if;
 new.costo_unitario_stock:=round(c,8);new.valor_movimiento:=delta;new.valor_despues:=nuevo;
 update public.valor_existencias set valor=nuevo,costo_promedio=promedio,ultimo_movimiento=new.id,origen=v_origen where existencia_id=new.existencia_id;
 return new;
end $val$;
revoke all on function privado.valorar_movimiento_stock() from public,anon,authenticated,service_role;
create trigger valorar_movimiento_stock before insert on public.movimientos_kardex for each row execute function privado.valorar_movimiento_stock();

-- Keep the old logic internal; the only public entry point carries explicit acquisition cost.
alter function public.registrar_documento_stock(uuid,text,uuid,uuid,numeric,text) set schema privado;
revoke all on function privado.registrar_documento_stock(uuid,text,uuid,uuid,numeric,text) from public,anon,authenticated,service_role;
-- Pass cost into document before movement insertion, using a transaction-local context.
create function privado.costo_documento_stock() returns trigger language plpgsql set search_path='' as $val$
begin
 if new.tipo='entrada' then
  new.costo_entrada:=nullif(current_setting('sefting.costo_entrada',true),'')::numeric;
  if new.costo_entrada is null then raise exception 'Costo de entrada obligatorio'; end if;
 end if;
 return new;
end $val$;
revoke all on function privado.costo_documento_stock() from public,anon,authenticated,service_role;
create trigger costo_documento_stock before insert on public.documentos_stock for each row execute function privado.costo_documento_stock();
create function public.registrar_documento_stock(p_solicitud uuid,p_tipo text,p_origen uuid,p_destino uuid,p_cantidad numeric,p_motivo text,p_costo numeric default null) returns uuid
language plpgsql security definer set search_path='' as $val$
declare d public.documentos_stock; result uuid;
begin
 if coalesce(privado.rol_sistema(),'')<>'admin' then raise exception 'Operación no autorizada'; end if;
 if (p_tipo='entrada' and (p_costo is null or p_costo<0 or p_costo<>round(p_costo,4) or p_costo>=1000000000000)) or (p_tipo<>'entrada' and p_costo is not null) then raise exception 'Costo de entrada inválido u obligatorio'; end if;
 perform pg_catalog.pg_advisory_xact_lock(202611300002);
 select * into d from public.documentos_stock where solicitud=p_solicitud;
 if found and d.costo_entrada is distinct from p_costo then raise exception 'Solicitud reutilizada con costo distinto'; end if;
 perform set_config('sefting.costo_entrada',coalesce(p_costo::text,''),true);
 result:=privado.registrar_documento_stock(p_solicitud,p_tipo,p_origen,p_destino,p_cantidad,p_motivo);
 perform set_config('sefting.costo_entrada','',true);
 return result;
end $val$;
revoke all on function public.registrar_documento_stock(uuid,text,uuid,uuid,numeric,text,numeric) from public,anon,authenticated,service_role;
grant execute on function public.registrar_documento_stock(uuid,text,uuid,uuid,numeric,text,numeric) to authenticated;

create function public.consultar_valorizacion_erp(p_termino text default '',p_pagina integer default 1)
returns table(id uuid,codigo text,nombre text,almacen text,saldo numeric,costo_promedio numeric,valor numeric,origen text,stock_minimo numeric)
language sql stable security definer set search_path='' as $val$
 select e.id,p.codigo,p.nombre,a.nombre,e.fisico,v.costo_promedio,v.valor,v.origen,p.stock_minimo
 from public.existencias e join public.productos p on p.legacy_id=e.producto_legacy_id join public.almacenes a on a.legacy_id=e.almacen_legacy_id
 left join public.valor_existencias v on v.existencia_id=e.id
 where privado.rol_sistema()='admin' and p.controla_stock and p_pagina between 1 and 10000 and length(coalesce(p_termino,''))<=80
 and (coalesce(p_termino,'')='' or strpos(lower(p.nombre),lower(p_termino))>0 or strpos(lower(p.codigo),lower(p_termino))>0)
 order by p.nombre,a.nombre,e.id limit 51 offset ((greatest(1,least(p_pagina,10000))-1)::bigint*50)
$val$;
revoke all on function public.consultar_valorizacion_erp(text,integer) from public,anon,authenticated,service_role;
grant execute on function public.consultar_valorizacion_erp(text,integer) to authenticated;
create table public.conciliaciones_valor_stock (
 id uuid primary key default gen_random_uuid(), existencia_id uuid not null references public.existencias(id),
 saldo numeric(16,4) not null, valor_anterior numeric(28,8), valor_nuevo numeric(28,8) not null,
 costo_nuevo numeric(16,4) not null, motivo text not null check(length(trim(motivo)) between 2 and 500),
 actor_id uuid not null references public.perfiles(id), fecha timestamptz not null default now()
);
alter table public.conciliaciones_valor_stock enable row level security;
revoke all on public.conciliaciones_valor_stock from public,anon,authenticated,service_role;
grant select on public.conciliaciones_valor_stock to authenticated;
create policy conciliaciones_admin on public.conciliaciones_valor_stock for select to authenticated using ((select privado.rol_sistema())='admin');
create trigger conciliacion_inmutable before update or delete on public.conciliaciones_valor_stock for each row execute function privado.kardex_inmutable();
create trigger auditoria_conciliacion after insert on public.conciliaciones_valor_stock for each row execute function privado.registrar_auditoria();
create function public.conciliar_valor_stock_erp(p_existencia uuid,p_costo numeric,p_motivo text) returns uuid
language plpgsql security definer set search_path='' as $val$
declare e public.existencias; p public.productos; v public.valor_existencias; rid uuid; importe numeric;
begin
 if coalesce(privado.rol_sistema(),'')<>'admin' then raise exception 'Operación no autorizada'; end if;
 if p_costo is null or p_costo<0 or p_costo<>round(p_costo,4) or p_costo>=1000000000000 or coalesce(length(trim(p_motivo)),0) not between 2 and 500 then raise exception 'Conciliación inválida'; end if;
 perform pg_catalog.pg_advisory_xact_lock(202611300002);
 select * into e from public.existencias where id=p_existencia for update;
 if not found or e.fisico<0 then raise exception 'Conciliar saldo físico antes del costo'; end if;
 select * into strict p from public.productos where legacy_id=e.producto_legacy_id for update;
 if not p.controla_stock then raise exception 'El servicio no tiene valorización de existencias'; end if;
 select * into v from public.valor_existencias where existencia_id=e.id for update;
 if not found then raise exception 'Saldo sin registro de valorización'; end if;
 if v.origen='operativo' then raise exception 'Costo operativo: requiere procedimiento de ajuste contable'; end if;
 importe:=round(e.fisico*p_costo,8);
 insert into public.conciliaciones_valor_stock(existencia_id,saldo,valor_anterior,valor_nuevo,costo_nuevo,motivo,actor_id)
 values(e.id,e.fisico,v.valor,importe,p_costo,trim(p_motivo),auth.uid()) returning id into rid;
 -- Clear last movement: a reversal must not cross an independent cost reconciliation.
 update public.valor_existencias set valor=importe,costo_promedio=p_costo,origen='operativo',ultimo_movimiento=null where existencia_id=e.id;
 return rid;
end $val$;
revoke all on function public.conciliar_valor_stock_erp(uuid,numeric,text) from public,anon,authenticated,service_role;
grant execute on function public.conciliar_valor_stock_erp(uuid,numeric,text) to authenticated;
create function public.consultar_alertas_stock_erp(p_pagina integer default 1)
returns table(producto_id uuid,codigo text,nombre text,unidad text,saldo numeric,minimo numeric)
language sql stable security definer set search_path='' as $val$
 select p.id,p.codigo,p.nombre,p.unidad,coalesce(sum(e.fisico) filter(where a.activo),0),p.stock_minimo
 from public.productos p left join public.existencias e on e.producto_legacy_id=p.legacy_id left join public.almacenes a on a.legacy_id=e.almacen_legacy_id
 where privado.rol_sistema() in ('admin','vendedor','caja') and p.activo and p.controla_stock and p_pagina between 1 and 10000
 group by p.id,p.codigo,p.nombre,p.unidad,p.stock_minimo
 having coalesce(sum(e.fisico) filter(where a.activo),0)<=p.stock_minimo
 order by coalesce(sum(e.fisico) filter(where a.activo),0),p.nombre,p.id
 limit 51 offset ((greatest(1,least(p_pagina,10000))-1)::bigint*50)
$val$;
revoke all on function public.consultar_alertas_stock_erp(integer) from public,anon,authenticated,service_role;
grant execute on function public.consultar_alertas_stock_erp(integer) to authenticated;
commit;
