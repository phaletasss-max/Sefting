-- PT-11.4 · Catálogos editables desde Configuración → Catálogos.
--
--   * checklist_puntos: plantillas de lista de control. «revision_acta» trae los 13 puntos
--     base del acta (fijos: los PDF los imprimen en su cuadrícula) y el administrador agrega
--     puntos nuevos sin programar; «control_calidad» queda lista para PT-23.
--     privado.revision_acta pasa a exigir los puntos activos de la plantilla y guarda en el
--     acta el nombre de los puntos agregados («adicionales»), para que el PDF los imprima
--     igual aunque luego se renombren o desactiven.
--   * productos.tiempo_estandar_min: tiempo estándar de cada servicio (PT-22 lo usará en
--     las tareas de la OT), editable con el precio en guardar_servicio_catalogo_erp.
--   * categorias_producto: lista administrada de categorías; renombrar una categoría
--     corrige todos los productos que la usan.
-- Nada se borra: los puntos y categorías se desactivan.

-- ------------------------------------------------------------ Listas de control
create table public.checklist_puntos (
  id uuid primary key default gen_random_uuid(),
  plantilla text not null check (plantilla in ('revision_acta', 'control_calidad')),
  clave text not null check (clave ~ '^[a-z][a-z0-9_]{1,39}$'),
  etiqueta text not null check (length(etiqueta) between 2 and 80),
  orden integer not null default 1000 check (orden between 0 and 9999),
  activo boolean not null default true,
  base boolean not null default false,
  creado timestamptz not null default now(),
  creado_por uuid references public.perfiles(id),
  actualizado timestamptz,
  actualizado_por uuid references public.perfiles(id),
  unique (plantilla, clave),
  check (not base or activo)
);
insert into public.checklist_puntos (plantilla, clave, etiqueta, orden, base)
select 'revision_acta', p.clave, p.etiqueta, p.orden * 10, true
from (values
  (1, 'pintura', 'Pintura y carrocería'), (2, 'parabrisas', 'Parabrisas'),
  (3, 'lunas', 'Lunas y ventanas'), (4, 'espejos', 'Espejos'), (5, 'luces', 'Faros y luces'),
  (6, 'aros', 'Aros'), (7, 'tapas', 'Tapas de aro'), (8, 'llantas', 'Llantas'),
  (9, 'repuesto', 'Llanta de repuesto'), (10, 'herramientas', 'Gata y llave de ruedas'),
  (11, 'plumillas', 'Plumillas'), (12, 'radio', 'Radio o pantalla'), (13, 'tapiz', 'Tapiz y asientos')
) p(orden, clave, etiqueta);

alter table public.checklist_puntos enable row level security;
revoke all on public.checklist_puntos from public, anon, authenticated, service_role;
grant select on public.checklist_puntos to authenticated;
create policy checklist_puntos_lectura on public.checklist_puntos for select to authenticated
  using ((select privado.rol_sistema()) is not null);
create trigger auditoria_checklist_puntos after insert or update or delete on public.checklist_puntos
  for each row execute function privado.registrar_auditoria();

-- Alta (p_id null) o edición de un punto agregado. Los puntos base no se editan.
create function public.guardar_punto_checklist_erp(
  p_id uuid, p_plantilla text, p_etiqueta text, p_orden integer, p_activo boolean
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_etiqueta text := regexp_replace(btrim(coalesce(p_etiqueta, '')), '\s+', ' ', 'g');
  v_actual public.checklist_puntos;
  v_clave text;
  v_id uuid;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_plantilla, '') not in ('revision_acta', 'control_calidad') then
    raise exception 'Elige la lista: revisión del acta o control de calidad' using errcode = '22023';
  end if;
  if length(v_etiqueta) not between 2 and 80 then
    raise exception 'Escribe el nombre del punto (2 a 80 caracteres)' using errcode = '22023';
  end if;
  if p_orden is null or p_orden not between 0 and 9999 then
    raise exception 'El orden va de 0 a 9999' using errcode = '22023';
  end if;
  if p_activo is null then
    raise exception 'Indica si el punto está activo' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(202612070502);
  if exists (select 1 from public.checklist_puntos c
             where c.plantilla = p_plantilla and lower(c.etiqueta) = lower(v_etiqueta)
               and c.id is distinct from p_id) then
    raise exception 'Ya existe un punto llamado «%» en esta lista', v_etiqueta using errcode = '22023';
  end if;

  if p_id is not null then
    select * into v_actual from public.checklist_puntos where id = p_id for update;
    if not found or v_actual.plantilla <> p_plantilla then
      raise exception 'El punto no existe' using errcode = '22023';
    end if;
    if v_actual.base then
      raise exception 'Los puntos base del acta son fijos: agrega uno nuevo' using errcode = '22023';
    end if;
    update public.checklist_puntos set etiqueta = v_etiqueta, orden = p_orden, activo = p_activo,
      actualizado = now(), actualizado_por = auth.uid()
    where id = p_id;
    return p_id;
  end if;

  if (select count(*) from public.checklist_puntos c where c.plantilla = p_plantilla and c.activo) >= 40 then
    raise exception 'La lista ya tiene 40 puntos activos: desactiva alguno antes de agregar otro'
      using errcode = '22023';
  end if;
  -- Clave estable a partir del nombre (no cambia si luego se renombra).
  v_clave := left(btrim(regexp_replace(lower(translate(v_etiqueta, 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunaeiouun')),
    '[^a-z0-9]+', '_', 'g'), '_'), 30);
  if v_clave !~ '^[a-z]' then
    v_clave := 'p_' || v_clave;
  end if;
  if length(v_clave) < 2 then
    v_clave := 'punto';
  end if;
  if exists (select 1 from public.checklist_puntos c where c.plantilla = p_plantilla and c.clave = v_clave) then
    v_clave := left(v_clave, 30) || '_' || substr(md5(gen_random_uuid()::text), 1, 6);
  end if;
  insert into public.checklist_puntos (plantilla, clave, etiqueta, orden, activo, creado_por)
  values (p_plantilla, v_clave, v_etiqueta, p_orden, p_activo, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

-- Revisión del acta con los puntos activos de la plantilla (reemplaza la versión de
-- 20261204000100_actas_danos: misma validación y mismos daños, puntos desde la tabla).
create or replace function privado.revision_acta(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_puntos text[];
  v_adicionales jsonb;
  v_items jsonb;
  v_detalle text;
  v_objetos text;
  v_llaves text;
  v_resultado jsonb;
begin
  if p is null or p = '{}'::jsonb or jsonb_typeof(p) = 'null' then
    return '{}'::jsonb;
  end if;
  if jsonb_typeof(p) <> 'object' or jsonb_typeof(p->'items') is distinct from 'object' then
    raise exception 'Revisión del vehículo inválida' using errcode = '22023';
  end if;
  select array_agg(c.clave order by c.orden, c.clave),
    coalesce(jsonb_agg(jsonb_build_object('clave', c.clave, 'etiqueta', c.etiqueta)
      order by c.orden, c.clave) filter (where not c.base), '[]'::jsonb)
  into v_puntos, v_adicionales
  from public.checklist_puntos c where c.plantilla = 'revision_acta' and c.activo;
  v_items := p->'items';
  if (select count(*) from jsonb_object_keys(v_items)) <> cardinality(v_puntos)
     or exists (
       select 1 from jsonb_each(v_items) e
       where not (e.key = any (v_puntos)) or jsonb_typeof(e.value) <> 'string'
         or e.value #>> '{}' not in ('bien', 'danado', 'falta')
     ) then
    raise exception 'Revisa todos los puntos del vehículo' using errcode = '22023';
  end if;
  v_detalle := btrim(coalesce(p->>'detalle', ''));
  v_objetos := btrim(coalesce(p->>'objetos', ''));
  v_llaves := btrim(coalesce(p->>'llaves', ''));
  if length(v_detalle) > 1000 or length(v_objetos) > 500 or v_llaves !~ '^([0-9]{1,2})?$' then
    raise exception 'Revisión del vehículo inválida' using errcode = '22023';
  end if;
  if v_detalle = '' and exists (select 1 from jsonb_each_text(v_items) e where e.value <> 'bien') then
    raise exception 'Describe los daños o faltantes marcados' using errcode = '22023';
  end if;
  v_resultado := jsonb_build_object('items', v_items, 'detalle', v_detalle, 'objetos', v_objetos,
    'llaves', nullif(v_llaves, '')::integer);
  if jsonb_array_length(v_adicionales) > 0 then
    v_resultado := v_resultado || jsonb_build_object('adicionales', v_adicionales);
  end if;
  if p ? 'danos' then
    v_resultado := v_resultado || jsonb_build_object('danos', privado.validar_danos_acta(p->'danos'));
  end if;
  return v_resultado;
end $$;
revoke all on function privado.revision_acta(jsonb) from public, anon, authenticated, service_role;

-- ------------------------------------------------------------ Servicios
alter table public.productos
  add column tiempo_estandar_min integer check (tiempo_estandar_min is null or tiempo_estandar_min between 1 and 6000);

create function public.guardar_servicio_catalogo_erp(p_id text, p_precio numeric, p_minutos integer)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_actual public.productos;
  v_nuevo public.productos;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_precio is not null and (p_precio < 0 or p_precio > 99999999.99 or scale(p_precio) > 2) then
    raise exception 'El precio va de 0 a 99 999 999.99 con dos decimales' using errcode = '22023';
  end if;
  if p_minutos is not null and p_minutos not between 1 and 6000 then
    raise exception 'El tiempo estándar va de 1 a 6000 minutos' using errcode = '22023';
  end if;
  select * into v_actual from public.productos where legacy_id = p_id for update;
  if not found or v_actual.tipo <> 'servicio' then
    raise exception 'El servicio no existe' using errcode = '22023';
  end if;
  update public.productos set precio_minorista = p_precio, tiempo_estandar_min = p_minutos,
    actualizado_en = now()
  where legacy_id = p_id returning * into v_nuevo;
  -- productos no tiene columna id: se audita a mano como guardar_producto_erp.
  if to_jsonb(v_actual) - 'actualizado_en' is distinct from to_jsonb(v_nuevo) - 'actualizado_en' then
    insert into public.auditoria(actor_id, tabla, registro_id, operacion, antes, despues)
    values (auth.uid(), 'productos', md5(p_id)::uuid, 'UPDATE', to_jsonb(v_actual), to_jsonb(v_nuevo));
  end if;
end $$;

create function public.servicios_catalogo_erp() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor', 'caja', 'mecanico') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', p.legacy_id, 'nombre', p.nombre, 'categoria', p.categoria,
      'precio', p.precio_minorista, 'minutos', p.tiempo_estandar_min, 'activo', p.activo)
      order by p.activo desc, p.categoria, p.nombre)
    from public.productos p where p.tipo = 'servicio'
  ), '[]'::jsonb);
end $$;

-- ------------------------------------------------------------ Categorías
create table public.categorias_producto (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(nombre) between 2 and 60),
  activo boolean not null default true,
  creado timestamptz not null default now(),
  creado_por uuid references public.perfiles(id),
  actualizado timestamptz,
  actualizado_por uuid references public.perfiles(id)
);
create unique index categorias_producto_nombre on public.categorias_producto (lower(nombre));
-- Parte de las categorías que ya usan los productos.
insert into public.categorias_producto (nombre)
select distinct on (lower(btrim(p.categoria))) btrim(p.categoria)
from public.productos p where length(btrim(p.categoria)) between 2 and 60
order by lower(btrim(p.categoria)), btrim(p.categoria);

alter table public.categorias_producto enable row level security;
revoke all on public.categorias_producto from public, anon, authenticated, service_role;
grant select on public.categorias_producto to authenticated;
create policy categorias_producto_lectura on public.categorias_producto for select to authenticated
  using ((select privado.rol_sistema()) is not null);
create trigger auditoria_categorias_producto after insert or update or delete on public.categorias_producto
  for each row execute function privado.registrar_auditoria();

-- Categorías con cuántos productos y servicios las usan (cualquier rol del sistema).
create function public.categorias_producto_erp() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if privado.rol_sistema() is null then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', c.id, 'nombre', c.nombre, 'activo', c.activo,
      'productos', (select count(*) from public.productos p where btrim(p.categoria) = c.nombre))
      order by c.activo desc, lower(c.nombre))
    from public.categorias_producto c
  ), '[]'::jsonb);
end $$;

-- Alta (p_id null), cambio de nombre o desactivación. Al renombrar, los productos que
-- usaban el nombre anterior pasan al nuevo (una fila de auditoría por el cambio masivo).
create function public.guardar_categoria_producto_erp(p_id uuid, p_nombre text, p_activo boolean)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_nombre text := regexp_replace(btrim(coalesce(p_nombre, '')), '\s+', ' ', 'g');
  v_actual public.categorias_producto;
  v_id uuid;
  v_productos integer := 0;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_nombre) not between 2 and 60 then
    raise exception 'Escribe el nombre de la categoría (2 a 60 caracteres)' using errcode = '22023';
  end if;
  if p_activo is null then
    raise exception 'Indica si la categoría está activa' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(202612070503);
  if exists (select 1 from public.categorias_producto c
             where lower(c.nombre) = lower(v_nombre) and c.id is distinct from p_id) then
    raise exception 'Ya existe la categoría «%»', v_nombre using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.categorias_producto (nombre, activo, creado_por)
    values (v_nombre, p_activo, auth.uid()) returning id into v_id;
    return jsonb_build_object('id', v_id, 'productos', 0);
  end if;
  select * into v_actual from public.categorias_producto where id = p_id for update;
  if not found then
    raise exception 'La categoría no existe' using errcode = '22023';
  end if;
  update public.categorias_producto set nombre = v_nombre, activo = p_activo,
    actualizado = now(), actualizado_por = auth.uid()
  where id = p_id;
  if v_actual.nombre <> v_nombre then
    update public.productos set categoria = v_nombre, actualizado_en = now()
    where btrim(categoria) = v_actual.nombre;
    get diagnostics v_productos = row_count;
    if v_productos > 0 then
      insert into public.auditoria(actor_id, tabla, registro_id, operacion, antes, despues)
      values (auth.uid(), 'productos', p_id, 'UPDATE',
        jsonb_build_object('categoria', v_actual.nombre),
        jsonb_build_object('categoria', v_nombre, 'productos', v_productos));
    end if;
  end if;
  return jsonb_build_object('id', p_id, 'productos', v_productos);
end $$;

revoke all on function public.guardar_punto_checklist_erp(uuid, text, text, integer, boolean) from public, anon, service_role;
revoke all on function public.guardar_servicio_catalogo_erp(text, numeric, integer) from public, anon, service_role;
revoke all on function public.servicios_catalogo_erp() from public, anon, service_role;
revoke all on function public.categorias_producto_erp() from public, anon, service_role;
revoke all on function public.guardar_categoria_producto_erp(uuid, text, boolean) from public, anon, service_role;
grant execute on function public.guardar_punto_checklist_erp(uuid, text, text, integer, boolean) to authenticated;
grant execute on function public.guardar_servicio_catalogo_erp(text, numeric, integer) to authenticated;
grant execute on function public.servicios_catalogo_erp() to authenticated;
grant execute on function public.categorias_producto_erp() to authenticated;
grant execute on function public.guardar_categoria_producto_erp(uuid, text, boolean) to authenticated;
