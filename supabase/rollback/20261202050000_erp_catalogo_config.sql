-- Only before accepting Phase 1 writes. Take a verified backup first.
begin;
do $$ begin
 if exists(select 1 from public.auditoria where tabla in ('productos','producto_costos','configuracion_erp','categorias_catalogo') and actor_id is not null) then
 raise exception 'Hay operaciones ERP: no ejecutar una reversión destructiva; restaurar backup o corregir hacia adelante';
 end if;
end $$;
drop trigger auditoria_productos_erp on public.productos;
drop function public.guardar_configuracion_erp(numeric,numeric,integer,boolean,boolean,boolean);
drop function public.guardar_catalogo_erp(jsonb);
drop function public.detalle_catalogo_erp(uuid);
drop function public.listar_catalogo_erp(text,text,integer);
drop function public.guardar_categoria_erp(uuid,text,boolean),public.eliminar_categoria_erp(uuid);
alter table public.productos drop constraint productos_categoria_fk;
drop table public.categorias_catalogo;
drop table public.configuracion_erp;
drop table public.producto_costos;
alter table public.productos drop constraint productos_precio_valido,drop constraint productos_control_stock,drop constraint productos_codigo_formato,drop constraint productos_codigo_unico,
 drop column publicar_web,drop column stock_minimo,drop column afecto_igv,drop column controla_stock,drop column codigo,drop column id;
commit;
