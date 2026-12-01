create table public.empresa (
  legacy_id text primary key,
  nombre text not null,
  nombre_comercial text not null,
  ruc text not null,
  direccion text not null,
  ciudad text not null,
  telefono text not null,
  whatsapp text not null check (whatsapp ~ '^519[0-9]{8}$'),
  email text not null,
  rubro text not null,
  eslogan text not null
);

create table public.productos (
  legacy_id text primary key,
  slug text unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  nombre text not null,
  categoria text not null,
  marca text not null,
  descripcion text not null,
  unidad text not null,
  tipo text not null,
  activo boolean not null,
  costo numeric,
  precio_minorista numeric,
  proveedor_legacy_id text
);

create table public.existencias (
  legacy_id text primary key,
  producto_legacy_id text not null references public.productos(legacy_id),
  almacen_legacy_id text not null,
  fisico numeric not null
);
create index existencias_producto_idx on public.existencias(producto_legacy_id);

alter table public.empresa enable row level security;
alter table public.productos enable row level security;
alter table public.existencias enable row level security;

revoke all on public.empresa, public.productos, public.existencias, public.solicitudes_cita
  from public, anon, authenticated, service_role;
grant select, insert, update on public.empresa, public.productos to service_role;
grant select, insert, update, delete on public.existencias to service_role;
grant insert on public.solicitudes_cita to service_role;

-- These views intentionally use their owner's rights. The fixed projections
-- are the public contract and the base tables have no public grants or policies.
create view public.empresa_publica with (security_barrier = true) as
  select nombre, nombre_comercial, ruc, direccion, ciudad, telefono, whatsapp, email, rubro, eslogan
  from public.empresa where legacy_id = 'config-empresa';

create view public.catalogo_publico with (security_barrier = true) as
  select p.slug, p.nombre, p.categoria, p.marca, p.descripcion, p.unidad, true as disponible
  from public.productos p
  join (
    select producto_legacy_id from public.existencias
    group by producto_legacy_id having sum(fisico) > 0
  ) e on e.producto_legacy_id = p.legacy_id
  where p.activo and p.tipo = 'almacenable' and p.slug is not null and p.nombre <> '';

revoke all on public.empresa_publica, public.catalogo_publico from public, anon, authenticated, service_role;
grant select on public.empresa_publica, public.catalogo_publico to anon;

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
