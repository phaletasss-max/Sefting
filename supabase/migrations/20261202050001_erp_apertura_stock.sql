-- One-time opening, then append-only movements. Never overwrite a live balance with a legacy export.
do $$ begin
 if exists(select 1 from public.existencias where fisico<>round(fisico,4) or abs(fisico)>=1000000000000) then raise exception 'Conciliar precisión y rango del stock anterior antes de migrar'; end if;
end $$;
create table public.almacenes (
 id uuid primary key default gen_random_uuid(), legacy_id text not null unique,
 nombre text not null, activo boolean not null default true, predeterminado boolean not null default false
);
create unique index almacenes_unico_default on public.almacenes(predeterminado) where predeterminado;
insert into public.almacenes(legacy_id,nombre,predeterminado) values('erp-default','Almacén principal',true);
insert into public.almacenes(legacy_id,nombre) select distinct almacen_legacy_id,almacen_legacy_id from public.existencias on conflict do nothing;
alter table public.existencias add column id uuid not null default gen_random_uuid() unique;
alter table public.existencias add foreign key(almacen_legacy_id) references public.almacenes(legacy_id);
create table public.movimientos_kardex (
 id uuid primary key default gen_random_uuid(),
 existencia_id uuid not null references public.existencias(id),
 producto_id uuid not null references public.productos(id),
 almacen_id uuid not null references public.almacenes(id),
 tipo text not null check(tipo in ('apertura','ajuste')),
 cantidad numeric(16,4) not null,
 saldo_antes numeric(16,4) not null,
 saldo_despues numeric(16,4) not null,
 motivo text not null check(length(trim(motivo)) between 2 and 500),
 actor_id uuid references public.perfiles(id),
 fecha timestamptz not null default now(),
 check(saldo_antes+cantidad=saldo_despues)
);
create unique index kardex_apertura_unica on public.movimientos_kardex(existencia_id) where tipo='apertura';
create index kardex_producto_fecha on public.movimientos_kardex(producto_id,fecha,id);
alter table public.configuracion_erp add column apertura_legacy_cerrada boolean not null default false;
insert into public.movimientos_kardex(existencia_id,producto_id,almacen_id,tipo,cantidad,saldo_antes,saldo_despues,motivo)
select e.id,p.id,a.id,'apertura',e.fisico,0,e.fisico,'Saldo de apertura del ERP anterior'
from public.existencias e join public.productos p on p.legacy_id=e.producto_legacy_id join public.almacenes a on a.legacy_id=e.almacen_legacy_id;
update public.configuracion_erp set apertura_legacy_cerrada=exists(select 1 from public.existencias) where clave='principal';
alter table public.almacenes enable row level security;
alter table public.movimientos_kardex enable row level security;
revoke all on public.almacenes,public.movimientos_kardex from public,anon,authenticated,service_role;
grant select on public.almacenes,public.movimientos_kardex to authenticated;
create policy almacenes_lectura on public.almacenes for select to authenticated using ((select privado.rol_sistema()) in ('admin','vendedor','caja'));
create policy kardex_admin on public.movimientos_kardex for select to authenticated using ((select privado.rol_sistema())='admin');
create trigger auditoria_almacenes after insert or update on public.almacenes for each row execute function privado.registrar_auditoria();
create trigger auditoria_kardex after insert on public.movimientos_kardex for each row execute function privado.registrar_auditoria();
create trigger auditoria_existencias after insert or update on public.existencias for each row execute function privado.registrar_auditoria();
revoke insert,update,delete on public.existencias from service_role;
create function privado.proteger_existencias() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='DELETE' or current_user<>pg_catalog.pg_get_userbyid((select relowner from pg_catalog.pg_class where oid=tg_relid))
 or coalesce(current_setting('sefting.movimiento_autorizado',true),'')<>'on'
 then raise exception 'Existencias solo modificables mediante movimientos autorizados'; end if;
 return new;
end $$;
create trigger proteger_existencias before insert or update or delete on public.existencias for each row execute function privado.proteger_existencias();
create function privado.kardex_inmutable() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Kardex inmutable'; end $$;
create trigger kardex_inmutable before update or delete on public.movimientos_kardex for each row execute function privado.kardex_inmutable();
revoke all on function privado.proteger_existencias(),privado.kardex_inmutable() from public,anon,authenticated;
create function public.ajustar_stock_erp(existencia uuid, delta numeric, razon text) returns uuid
language plpgsql security definer set search_path='' as $$
declare e public.existencias; p public.productos; a uuid; result uuid; saldo numeric;
begin
 if coalesce(privado.rol_sistema(),'')<>'admin' then raise exception 'Operación no autorizada'; end if;
 if delta is null or delta=0 or delta<>round(delta,4) or coalesce(length(trim(razon)),0) not between 2 and 500
 then raise exception 'Ajuste inválido'; end if;
 perform pg_catalog.pg_advisory_xact_lock(202611300002);
 select * into strict e from public.existencias where id=existencia for update;
 select * into strict p from public.productos where legacy_id=e.producto_legacy_id for update;
 if not p.controla_stock or not p.activo then raise exception 'Producto no habilitado para movimientos'; end if;
 select id into strict a from public.almacenes where legacy_id=e.almacen_legacy_id and activo;
 saldo:=e.fisico+delta;
 if saldo<0 and not (select stock_negativo from public.configuracion_erp where clave='principal') then raise exception 'Stock negativo bloqueado'; end if;
 perform set_config('sefting.movimiento_autorizado','on',true);
 update public.existencias set fisico=saldo where id=e.id;
 perform set_config('sefting.movimiento_autorizado','off',true);
 insert into public.movimientos_kardex(existencia_id,producto_id,almacen_id,tipo,cantidad,saldo_antes,saldo_despues,motivo,actor_id)
 values(e.id,p.id,a,'ajuste',delta,e.fisico,saldo,trim(razon),auth.uid()) returning id into result;
 return result;
end $$;
create function public.listar_saldos_erp(termino text default '') returns table(id uuid,codigo text,nombre text,almacen text,saldo numeric)
language sql stable security definer set search_path='' as $$
 select e.id,p.codigo,p.nombre,a.nombre,e.fisico from public.existencias e
 join public.productos p on p.legacy_id=e.producto_legacy_id join public.almacenes a on a.legacy_id=e.almacen_legacy_id
 where privado.rol_sistema()='admin' and coalesce(length(termino),0)<=80 and
 (coalesce(termino,'')='' or strpos(lower(p.nombre),lower(termino))>0 or strpos(lower(p.codigo),lower(termino))>0)
 order by p.nombre,a.nombre,e.id limit 200
$$;
revoke all on function public.ajustar_stock_erp(uuid,numeric,text),public.listar_saldos_erp(text) from public,anon;
grant execute on function public.ajustar_stock_erp(uuid,numeric,text),public.listar_saldos_erp(text) to authenticated;

-- Keep the existing public view and its revoked access unchanged; no web route is altered.
drop function public.importar_catalogo_legacy(jsonb);
alter table public.productos drop column costo;
create function public.importar_catalogo_legacy(datos jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare item jsonb; fila jsonb; p_id uuid; e_id uuid; a_id uuid; cantidad numeric; cerrado boolean; diferencias jsonb;
begin
 perform pg_catalog.pg_advisory_xact_lock(202611300002);
 select apertura_legacy_cerrada into strict cerrado from public.configuracion_erp where clave='principal' for update;
 insert into public.empresa select e.* from pg_catalog.jsonb_populate_record(null::public.empresa,datos->'empresa') e
 on conflict(legacy_id) do update set nombre=excluded.nombre,nombre_comercial=excluded.nombre_comercial,ruc=excluded.ruc,
 direccion=excluded.direccion,ciudad=excluded.ciudad,telefono=excluded.telefono,whatsapp=excluded.whatsapp,email=excluded.email,rubro=excluded.rubro,eslogan=excluded.eslogan;
 for item in select value from jsonb_array_elements(datos->'productos') loop
  p_id:=null;
  if not exists(select 1 from public.productos where legacy_id=item->>'legacy_id') then insert into public.categorias_catalogo(nombre) values(item->>'categoria') on conflict do nothing; end if;
  insert into public.productos(legacy_id,codigo,slug,nombre,categoria,marca,descripcion,unidad,tipo,activo,precio_minorista,proveedor_legacy_id,controla_stock,publicar_web)
  values(item->>'legacy_id','LEG-'||upper(md5(item->>'legacy_id')),item->>'slug',item->>'nombre',item->>'categoria',item->>'marca',
  item->>'descripcion',item->>'unidad',item->>'tipo',(item->>'activo')::boolean,(item->>'precio_minorista')::numeric,item->>'proveedor_legacy_id',
  item->>'tipo'='almacenable',item->>'tipo'='almacenable' and item->>'slug' is not null)
  on conflict(legacy_id) do nothing returning id into p_id;
  if p_id is not null then insert into public.producto_costos(id,costo) values(p_id,(item->>'costo')::numeric); end if;
 end loop;
 if not cerrado then
  perform set_config('sefting.movimiento_autorizado','on',true);
  for fila in select value from jsonb_array_elements(datos->'existencias') loop
   select id into strict p_id from public.productos where legacy_id=fila->>'producto_legacy_id';
   -- Preserve historical balances including negative balances and legacy service anomalies; no further adjustments to services.
   cantidad:=(fila->>'fisico')::numeric;
   if cantidad<>round(cantidad,4) then raise exception 'Precisión de apertura excedida'; end if;
   insert into public.almacenes(legacy_id,nombre) values(fila->>'almacen_legacy_id',fila->>'almacen_legacy_id') on conflict do nothing;
   select id into strict a_id from public.almacenes where legacy_id=fila->>'almacen_legacy_id';
   insert into public.existencias(legacy_id,producto_legacy_id,almacen_legacy_id,fisico)
   values(fila->>'legacy_id',fila->>'producto_legacy_id',fila->>'almacen_legacy_id',cantidad) returning id into e_id;
   insert into public.movimientos_kardex(existencia_id,producto_id,almacen_id,tipo,cantidad,saldo_antes,saldo_despues,motivo)
   values(e_id,p_id,a_id,'apertura',cantidad,0,cantidad,'Saldo de apertura del ERP anterior');
  end loop;
  perform set_config('sefting.movimiento_autorizado','off',true);
  if exists(select 1 from public.existencias) then update public.configuracion_erp set apertura_legacy_cerrada=true where clave='principal'; end if;
 end if;
 with fuente as (select x->>'legacy_id' as id,x->>'producto_legacy_id' as producto,x->>'almacen_legacy_id' as almacen,(x->>'fisico')::numeric as saldo from jsonb_array_elements(datos->'existencias') x),
 comparacion as (select coalesce(f.id,e.legacy_id) as id,f.saldo as anterior,e.fisico as actual,
 f.producto as producto_origen,e.producto_legacy_id as producto_actual,f.almacen as almacen_origen,e.almacen_legacy_id as almacen_actual
 from fuente f full join public.existencias e on e.legacy_id=f.id
 where f.saldo is distinct from e.fisico or f.producto is distinct from e.producto_legacy_id or f.almacen is distinct from e.almacen_legacy_id)
 select coalesce(jsonb_agg(to_jsonb(c) order by c.id),'[]'::jsonb) into diferencias from comparacion c;
 return jsonb_build_object('apertura_previamente_cerrada',cerrado,'diferencias',diferencias);
end $$;
revoke all on function public.importar_catalogo_legacy(jsonb) from public,anon,authenticated;
grant execute on function public.importar_catalogo_legacy(jsonb) to service_role;

-- Manual opening is explicitly enabled only after the legacy snapshot is sealed.
create function public.cerrar_apertura_legacy_erp(confirmacion text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if coalesce(privado.rol_sistema(),'')<>'admin' or confirmacion is distinct from 'CERRAR APERTURA' then raise exception 'Confirmación administrativa requerida'; end if;
 perform pg_catalog.pg_advisory_xact_lock(202611300002);
 update public.configuracion_erp set apertura_legacy_cerrada=true where clave='principal' and not apertura_legacy_cerrada;
end $$;
create function public.abrir_saldo_erp(producto uuid,almacen uuid,delta numeric,razon text) returns uuid
language plpgsql security definer set search_path='' as $$
declare p public.productos; a public.almacenes; e uuid;
begin
 if coalesce(privado.rol_sistema(),'')<>'admin' then raise exception 'Operación no autorizada'; end if;
 perform pg_catalog.pg_advisory_xact_lock(202611300002);
 if not (select apertura_legacy_cerrada from public.configuracion_erp where clave='principal') then raise exception 'Importar o cerrar apertura legacy primero'; end if;
 select * into strict p from public.productos where id=producto and activo and controla_stock for update;
 select * into strict a from public.almacenes where id=almacen and activo;
 if exists(select 1 from public.existencias where producto_legacy_id=p.legacy_id and almacen_legacy_id=a.legacy_id) then raise exception 'Saldo existente: usar ajuste'; end if;
 perform set_config('sefting.movimiento_autorizado','on',true);
 insert into public.existencias(legacy_id,producto_legacy_id,almacen_legacy_id,fisico) values('erp-'||gen_random_uuid(),p.legacy_id,a.legacy_id,0) returning id into e;
 perform set_config('sefting.movimiento_autorizado','off',true);
 insert into public.movimientos_kardex(existencia_id,producto_id,almacen_id,tipo,cantidad,saldo_antes,saldo_despues,motivo,actor_id)
 values(e,p.id,a.id,'apertura',0,0,0,'Alta de saldo operativo',auth.uid());
 return public.ajustar_stock_erp(e,delta,razon);
end $$;
revoke all on function public.cerrar_apertura_legacy_erp(text),public.abrir_saldo_erp(uuid,uuid,numeric,text) from public,anon;
grant execute on function public.cerrar_apertura_legacy_erp(text),public.abrir_saldo_erp(uuid,uuid,numeric,text) to authenticated;
