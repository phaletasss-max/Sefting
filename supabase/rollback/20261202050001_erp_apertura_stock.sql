-- Revert only before operational adjustments; retain initial stock and costs.
begin;
do $$ begin if exists(select 1 from public.movimientos_kardex where tipo<>'apertura') or exists(select 1 from public.auditoria where tabla in ('productos','producto_costos','configuracion_erp','categorias_catalogo','almacenes','existencias','movimientos_kardex') and actor_id is not null) then raise exception 'Hay movimientos operativos; revertir mediante backup conciliado o migración correctiva'; end if; end $$;
drop function public.importar_catalogo_legacy(jsonb);
alter table public.productos add column costo numeric;
update public.productos p set costo=c.costo from public.producto_costos c where c.id=p.id;
drop function public.abrir_saldo_erp(uuid,uuid,numeric,text);
drop function public.cerrar_apertura_legacy_erp(text);
drop function public.ajustar_stock_erp(uuid,numeric,text);
drop function public.listar_saldos_erp(text);
drop trigger proteger_existencias on public.existencias;
drop trigger auditoria_existencias on public.existencias;
drop table public.movimientos_kardex;
drop function privado.proteger_existencias();
drop function privado.kardex_inmutable();
alter table public.existencias drop constraint existencias_almacen_legacy_id_fkey,drop column id;
drop table public.almacenes;
alter table public.configuracion_erp drop column apertura_legacy_cerrada;
grant insert,update,delete on public.existencias to service_role;
create function public.importar_catalogo_legacy(datos jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(202611300002);

  insert into public.empresa
  select e.* from pg_catalog.jsonb_populate_record(null::public.empresa, datos->'empresa') e
  on conflict (legacy_id) do update set
    nombre = excluded.nombre, nombre_comercial = excluded.nombre_comercial, ruc = excluded.ruc,
    direccion = excluded.direccion, ciudad = excluded.ciudad, telefono = excluded.telefono,
    whatsapp = excluded.whatsapp, email = excluded.email, rubro = excluded.rubro, eslogan = excluded.eslogan;

  -- Clear slugs first so reassignment across two legacy rows works atomically.
  update public.productos set slug = null where legacy_id in (
    select p.legacy_id from pg_catalog.jsonb_populate_recordset(null::public.productos, datos->'productos') p
  );

  insert into public.productos
  select p.* from pg_catalog.jsonb_populate_recordset(null::public.productos, datos->'productos') p
  on conflict (legacy_id) do update set
    slug = excluded.slug, nombre = excluded.nombre, categoria = excluded.categoria,
    marca = excluded.marca, descripcion = excluded.descripcion, unidad = excluded.unidad,
    tipo = excluded.tipo, activo = excluded.activo, costo = excluded.costo,
    precio_minorista = excluded.precio_minorista, proveedor_legacy_id = excluded.proveedor_legacy_id;

  -- Stock is a complete snapshot for products included in the import.
  delete from public.existencias e where e.producto_legacy_id in (
    select p.legacy_id from pg_catalog.jsonb_populate_recordset(null::public.productos, datos->'productos') p
  ) and not exists (
    select 1 from pg_catalog.jsonb_populate_recordset(null::public.existencias, datos->'existencias') s
    where s.legacy_id = e.legacy_id
  );

  insert into public.existencias
  select s.* from pg_catalog.jsonb_populate_recordset(null::public.existencias, datos->'existencias') s
  on conflict (legacy_id) do update set
    producto_legacy_id = excluded.producto_legacy_id, almacen_legacy_id = excluded.almacen_legacy_id,
    fisico = excluded.fisico;
end;
$$;

revoke all on function public.importar_catalogo_legacy(jsonb) from public, anon, authenticated;
grant execute on function public.importar_catalogo_legacy(jsonb) to service_role;

commit;
