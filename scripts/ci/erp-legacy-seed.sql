-- CI only: synthetic legacy snapshot, before the four Phase 1 migrations.
insert into public.productos(legacy_id,slug,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista) values
('ci-filtro','ci-filtro','Filtro ficticio','Filtros','CI','','UND','almacenable',true,12.3456,50),
('ci-aceite','ci-aceite','Aceite ficticio','Lubricantes','CI','','L','almacenable',true,9.8765,25),
('ci-servicio',null,'Servicio ficticio','Taller','CI','','UND','servicio',true,0,100);
insert into public.existencias(legacy_id,producto_legacy_id,almacen_legacy_id,fisico) values
('ci-1','ci-filtro','a1',2),('ci-2','ci-aceite','a1',5.25),('ci-3','ci-filtro','a2',-1);
insert into public.clientes(id,nombre,documento) values('00000000-0000-4000-8000-000000000101','Propietario ficticio','00000000');
insert into public.vehiculos(id,cliente_id,placa,marca,modelo,kilometraje) values('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000101','CI001','CI','CI',100);
insert into public.visitas(id,vehiculo_id,cliente_id,estado,kilometraje) values('00000000-0000-4000-8000-000000000103','00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000101','cotizado',100);
insert into public.actas(visita_id,vehiculo_id,cliente_id,tipo,kilometraje,observaciones) values('00000000-0000-4000-8000-000000000103','00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000101','ingreso',100,'CI');
insert into public.cotizaciones(visita_id,vehiculo_id,cliente_id,descripcion,subtotal) values('00000000-0000-4000-8000-000000000103','00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000101','CI',100);
create schema ci_erp;
create table ci_erp.costos as select legacy_id,costo from public.productos;
create table ci_erp.stock as select legacy_id,fisico from public.existencias;
create table ci_erp.conteos as select 'productos' as tabla,count(*) as n from public.productos union all select 'existencias',count(*) from public.existencias union all select 'clientes',count(*) from public.clientes union all select 'vehiculos',count(*) from public.vehiculos union all select 'visitas',count(*) from public.visitas union all select 'actas',count(*) from public.actas union all select 'cotizaciones',count(*) from public.cotizaciones union all select 'ordenes_trabajo',count(*) from public.ordenes_trabajo;
table ci_erp.conteos;
