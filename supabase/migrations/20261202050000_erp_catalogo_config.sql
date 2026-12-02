-- Phase 1: catalog, private costs, configuration. No production activation.
alter table public.productos add column id uuid not null default gen_random_uuid() unique;
alter table public.productos add column codigo text;
update public.productos set codigo='LEG-'||upper(md5(legacy_id));
alter table public.productos alter column codigo set not null;
alter table public.productos alter column codigo set default ('P-'||upper(replace(gen_random_uuid()::text,'-','')));
alter table public.productos add constraint productos_codigo_formato check(codigo=upper(trim(codigo)) and length(codigo) between 1 and 80);
alter table public.productos add constraint productos_codigo_unico unique(codigo);
alter table public.productos add column controla_stock boolean not null default false;
update public.productos set controla_stock=(tipo='almacenable');
alter table public.productos add column afecto_igv boolean not null default true;
alter table public.productos add column stock_minimo numeric(16,4) not null default 0 check(stock_minimo>=0);
alter table public.productos add column publicar_web boolean not null default false;
update public.productos set publicar_web=(tipo='almacenable' and slug is not null);
alter table public.productos add constraint productos_control_stock check(not controla_stock or tipo='almacenable');
alter table public.productos add constraint productos_precio_valido check(precio_minorista is null or (precio_minorista>=0 and precio_minorista=round(precio_minorista,2))) not valid;

do $$ begin
 if exists(select 1 from public.productos where costo is not null and (costo<0 or costo<>round(costo,4) or costo>=1000000000000)) then raise exception 'Conciliar costos anteriores antes de migrar'; end if;
end $$;
create table public.producto_costos (
 id uuid primary key references public.productos(id),
 costo numeric(16,4) check(costo>=0),
 actualizado timestamptz not null default now()
);
insert into public.producto_costos(id,costo) select id,costo from public.productos;
alter table public.producto_costos enable row level security;
revoke all on public.producto_costos from public,anon,authenticated,service_role;
grant select on public.producto_costos to authenticated;
create policy producto_costos_admin on public.producto_costos for select to authenticated
 using ((select privado.rol_sistema())='admin');

create table public.configuracion_erp (
 id uuid primary key default gen_random_uuid(),
 clave text not null unique default 'principal' check(clave='principal'),
 tasa_igv numeric(5,2) not null default 18 check(tasa_igv between 0 and 100),
 max_descuento_vendedor numeric(5,2) not null default 0 check(max_descuento_vendedor between 0 and 100),
 vigencia_dias integer not null default 15 check(vigencia_dias between 1 and 365),
 stock_negativo boolean not null default false,
 precio_incluye_igv boolean not null default false,
 exigir_acta_ingreso_cerrada boolean not null default true
);
insert into public.configuracion_erp default values;
alter table public.configuracion_erp enable row level security;
revoke all on public.configuracion_erp from public,anon,authenticated,service_role;
grant select on public.configuracion_erp to authenticated;
create policy configuracion_erp_lectura on public.configuracion_erp for select to authenticated
 using ((select privado.rol_sistema()) in ('admin','vendedor','caja'));
create trigger auditoria_configuracion_erp after insert or update on public.configuracion_erp
 for each row execute function privado.registrar_auditoria();
create trigger auditoria_producto_costos after insert or update on public.producto_costos
 for each row execute function privado.registrar_auditoria();

-- Legacy importer is replaced in the following migration. During this
-- transitional commit it remains compatible, but no cost column is exposed
-- to any non-service session. Move its contents and remove the column in
-- the same migration that replaces the legacy RPC.
create function public.listar_catalogo_erp(termino text default '', clase text default '', pagina integer default 1)
returns table(id uuid,codigo text,nombre text,categoria text,marca text,descripcion text,unidad text,tipo text,activo boolean,
 precio numeric,afecto_igv boolean,controla_stock boolean,stock_minimo numeric,publicar_web boolean)
language sql stable security definer set search_path='' as $$
 select p.id,p.codigo,p.nombre,p.categoria,p.marca,p.descripcion,p.unidad,p.tipo,p.activo,
 p.precio_minorista,p.afecto_igv,p.controla_stock,p.stock_minimo,p.publicar_web
 from public.productos p
 where privado.rol_sistema() in ('admin','vendedor','caja')
 and coalesce(length(termino),0)<=80
 and (coalesce(clase,'')='' or (clase='servicio' and p.tipo='servicio') or (clase='producto' and p.tipo<>'servicio'))
 and (coalesce(trim(termino),'')='' or strpos(lower(p.nombre),lower(trim(termino)))>0
 or strpos(lower(p.codigo),lower(trim(termino)))>0 or strpos(lower(p.marca),lower(trim(termino)))>0)
 order by p.nombre,p.id limit 26 offset ((greatest(1,least(coalesce(pagina,1),1000))-1)*25)
$$;
create function public.detalle_catalogo_erp(producto uuid)
returns table(id uuid,codigo text,nombre text,categoria text,marca text,descripcion text,unidad text,tipo text,activo boolean,
 precio numeric,afecto_igv boolean,controla_stock boolean,stock_minimo numeric,publicar_web boolean)
language sql stable security definer set search_path='' as $$
 select p.id,p.codigo,p.nombre,p.categoria,p.marca,p.descripcion,p.unidad,p.tipo,p.activo,
 p.precio_minorista,p.afecto_igv,p.controla_stock,p.stock_minimo,p.publicar_web
 from public.productos p where p.id=producto and privado.rol_sistema() in ('admin','vendedor','caja')
$$;
create table public.categorias_catalogo (
 id uuid primary key default gen_random_uuid(), nombre text not null unique, activo boolean not null default true
);
insert into public.categorias_catalogo(nombre) select distinct categoria from public.productos;
alter table public.productos add constraint productos_categoria_fk foreign key(categoria) references public.categorias_catalogo(nombre) on update cascade;
alter table public.categorias_catalogo enable row level security;
revoke all on public.categorias_catalogo from public,anon,authenticated,service_role;
grant select on public.categorias_catalogo to authenticated;
create policy categorias_admin on public.categorias_catalogo for select to authenticated using ((select privado.rol_sistema())='admin');
create trigger auditoria_categorias after insert or update or delete on public.categorias_catalogo for each row execute function privado.registrar_auditoria();
create function public.guardar_categoria_erp(p_id uuid,p_nombre text,p_activo boolean) returns uuid
language plpgsql security definer set search_path='' as $cat$
declare resultado uuid;
begin
 if coalesce(privado.rol_sistema(),'')<>'admin' then raise exception 'Operación no autorizada'; end if;
 if coalesce(length(trim(p_nombre)),0) not between 1 and 100 or p_activo is null then raise exception 'Categoría inválida'; end if;
 if p_id is null then
 insert into public.categorias_catalogo(nombre,activo) values(trim(p_nombre),p_activo) returning id into resultado;
 else
 update public.categorias_catalogo set nombre=trim(p_nombre),activo=p_activo where id=p_id returning id into resultado;
 if not found then raise exception 'Categoría inexistente'; end if;
 end if;
 return resultado;
end $cat$;
create function public.eliminar_categoria_erp(p_id uuid) returns void language plpgsql security definer set search_path='' as $cat$
begin
 if coalesce(privado.rol_sistema(),'')<>'admin' then raise exception 'Operación no autorizada'; end if;
 if exists(select 1 from public.productos p join public.categorias_catalogo c on c.nombre=p.categoria where c.id=p_id) then raise exception 'Categoría con productos: inactivar'; end if;
 delete from public.categorias_catalogo where id=p_id;
 if not found then raise exception 'Categoría inexistente'; end if;
end $cat$;
revoke all on function public.guardar_categoria_erp(uuid,text,boolean),public.eliminar_categoria_erp(uuid) from public,anon;
grant execute on function public.guardar_categoria_erp(uuid,text,boolean),public.eliminar_categoria_erp(uuid) to authenticated;
create function public.guardar_catalogo_erp(p jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare resultado uuid; clave uuid; tipo_producto text; precio numeric; costo_producto numeric;
begin
 if coalesce(privado.rol_sistema(),'')<>'admin' then raise exception 'Operación no autorizada'; end if;
 clave:=nullif(p->>'id','')::uuid;
 tipo_producto:=p->>'tipo';
 precio:=nullif(p->>'precio','')::numeric;
 costo_producto:=nullif(p->>'costo','')::numeric;
 if tipo_producto is null or tipo_producto not in ('almacenable','servicio','combo')
 or coalesce(length(trim(p->>'nombre')),0) not between 2 and 180
 or coalesce(length(trim(p->>'codigo')),0) not between 1 and 80
 or coalesce(length(trim(p->>'categoria')),0) not between 1 and 100
 or coalesce(length(trim(p->>'unidad')),0) not between 1 and 30
 or coalesce(length(p->>'descripcion'),0)>2000 or coalesce(length(p->>'marca'),0)>100
 or precio is null or precio<0 or precio<>round(precio,2)
 or (costo_producto is not null and (costo_producto<0 or costo_producto<>round(costo_producto,4)))
 then raise exception 'Datos de catálogo inválidos'; end if;
 if not exists(select 1 from public.categorias_catalogo where nombre=trim(p->>'categoria') and activo) and not exists(select 1 from public.productos where id=clave and categoria=trim(p->>'categoria')) then raise exception 'Categoría no activa'; end if;
 if clave is null then
 insert into public.productos(legacy_id,codigo,nombre,categoria,marca,descripcion,unidad,tipo,activo,precio_minorista,afecto_igv,controla_stock,stock_minimo,publicar_web)
 values('erp-'||gen_random_uuid(),upper(trim(p->>'codigo')),trim(p->>'nombre'),trim(p->>'categoria'),coalesce(trim(p->>'marca'),''),
 coalesce(trim(p->>'descripcion'),''),trim(p->>'unidad'),tipo_producto,coalesce((p->>'activo')::boolean,true),precio,
 coalesce((p->>'afecto_igv')::boolean,true),coalesce((p->>'controla_stock')::boolean,false),coalesce((p->>'stock_minimo')::numeric,0),
 coalesce((p->>'publicar_web')::boolean,false)) returning id into resultado;
 else
 update public.productos set codigo=upper(trim(p->>'codigo')),nombre=trim(p->>'nombre'),categoria=trim(p->>'categoria'),
 marca=coalesce(trim(p->>'marca'),''),descripcion=coalesce(trim(p->>'descripcion'),''),unidad=trim(p->>'unidad'),
 tipo=tipo_producto,activo=coalesce((p->>'activo')::boolean,true),precio_minorista=precio,
 afecto_igv=coalesce((p->>'afecto_igv')::boolean,true),controla_stock=coalesce((p->>'controla_stock')::boolean,false),
 stock_minimo=coalesce((p->>'stock_minimo')::numeric,0),publicar_web=coalesce((p->>'publicar_web')::boolean,false)
 where id=clave returning id into resultado;
 if not found then raise exception 'Producto inexistente'; end if;
 end if;
 insert into public.producto_costos(id,costo) values(resultado,costo_producto)
 on conflict(id) do update set costo=excluded.costo,actualizado=now();
 return resultado;
end $$;
create function public.guardar_configuracion_erp(igv numeric, descuento numeric, vigencia integer, negativo boolean, incluye_igv boolean default false, exigir_acta boolean default true)
returns void language plpgsql security definer set search_path='' as $$
begin
 if coalesce(privado.rol_sistema(),'')<>'admin' then raise exception 'Operación no autorizada'; end if;
 if igv is null or igv<>round(igv,2) or descuento is null or descuento<>round(descuento,2) then raise exception 'Precisión inválida'; end if;
 update public.configuracion_erp set tasa_igv=igv,max_descuento_vendedor=descuento,vigencia_dias=vigencia,stock_negativo=negativo,precio_incluye_igv=incluye_igv,exigir_acta_ingreso_cerrada=exigir_acta where clave='principal';
end $$;
revoke all on function public.listar_catalogo_erp(text,text,integer),public.detalle_catalogo_erp(uuid),
 public.guardar_catalogo_erp(jsonb),public.guardar_configuracion_erp(numeric,numeric,integer,boolean,boolean,boolean) from public,anon;
grant execute on function public.listar_catalogo_erp(text,text,integer),public.detalle_catalogo_erp(uuid),
 public.guardar_catalogo_erp(jsonb),public.guardar_configuracion_erp(numeric,numeric,integer,boolean,boolean,boolean) to authenticated;
create trigger auditoria_productos_erp after insert or update on public.productos
 for each row execute function privado.registrar_auditoria();
