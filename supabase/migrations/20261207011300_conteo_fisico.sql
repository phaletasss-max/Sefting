-- PT-06.1 · Toma de inventario físico.
-- Un conteo abarca un almacén (y opcionalmente una categoría). Al abrirlo se congela el saldo
-- teórico de cada repuesto; las diferencias se calculan contra ese saldo aunque después haya
-- ventas o compras. Estados: abierto → contado → aprobado (PT-06.2) o anulado.

create table public.conteos_erp (
  id uuid primary key,
  numero bigint generated always as identity unique,
  almacen text not null,
  categoria text check (length(categoria) between 1 and 80),
  estado text not null default 'abierto' check (estado in ('abierto', 'contado', 'aprobado', 'anulado')),
  nota text check (length(nota) <= 240),
  abierto timestamptz not null default now(),
  abierto_por uuid not null references public.perfiles(id),
  contado timestamptz,
  contado_por uuid references public.perfiles(id),
  aprobado timestamptz,
  aprobado_por uuid references public.perfiles(id),
  anulado timestamptz,
  anulado_por uuid references public.perfiles(id),
  motivo_anulacion text check (length(motivo_anulacion) <= 240)
);
-- Un solo conteo en curso por almacén.
create unique index conteos_erp_en_curso on public.conteos_erp (almacen) where estado in ('abierto', 'contado');

create table public.conteo_lineas_erp (
  id uuid primary key default gen_random_uuid(),
  conteo_id uuid not null references public.conteos_erp(id),
  producto_id text not null references public.productos(legacy_id),
  teorico numeric(14,4) not null,
  costo_promedio numeric(14,6) not null default 0,
  contado numeric(14,4) check (contado >= 0),
  contado_en timestamptz,
  contado_por uuid references public.perfiles(id),
  unique (conteo_id, producto_id)
);

do $$
declare tabla text;
begin
  foreach tabla in array array['conteos_erp', 'conteo_lineas_erp'] loop
    execute format('alter table public.%I enable row level security', tabla);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', tabla);
    execute format('create trigger auditoria_%s after insert or update on public.%I for each row execute function privado.registrar_auditoria()', tabla, tabla);
  end loop;
end $$;
grant select on public.conteos_erp to authenticated;
-- Las líneas guardan el costo: se leen por conteo_diferencias_erp, que lo oculta a quien no es admin.
grant select (id, conteo_id, producto_id, teorico, contado, contado_en) on public.conteo_lineas_erp to authenticated;
create policy conteos_erp_lectura on public.conteos_erp for select to authenticated
  using ((select privado.rol_sistema()) in ('admin', 'vendedor', 'caja'));
create policy conteo_lineas_erp_lectura on public.conteo_lineas_erp for select to authenticated
  using ((select privado.rol_sistema()) in ('admin', 'vendedor', 'caja'));

-- Saldo y promedio de un repuesto en un almacén al momento indicado, según el kardex.
create function privado.saldo_kardex_a_erp(p_producto text, p_almacen text, p_momento timestamptz)
returns table(cantidad numeric, costo_promedio numeric)
language sql stable set search_path = '' as $$
  select coalesce(m.saldo_cantidad, 0), coalesce(m.costo_promedio, 0)
  from (select 1) x
  left join lateral (
    select k.saldo_cantidad, k.costo_promedio from public.movimientos_stock_erp k
    where k.producto_id = p_producto and k.almacen = p_almacen and k.fecha <= p_momento
    order by k.fecha desc, k.secuencia desc limit 1
  ) m on true;
$$;

create function public.abrir_conteo_erp(p_id uuid, p_almacen text, p_categoria text, p_nota text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_existente public.conteos_erp;
  v_categoria text := nullif(btrim(coalesce(p_categoria, '')), '');
  v_nota text := nullif(btrim(coalesce(p_nota, '')), '');
  v_momento timestamptz := now();
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or length(v_categoria) > 80 or length(v_nota) > 240 then
    raise exception 'Revisa la categoría (hasta 80 caracteres) y la nota (hasta 240)' using errcode = '22023';
  end if;
  select * into v_existente from public.conteos_erp where id = p_id;
  if found then
    if v_existente.almacen = p_almacen then return p_id; end if;
    raise exception 'La solicitud ya se usó para otro conteo' using errcode = '22023';
  end if;
  if not exists (select 1 from privado.almacenes_stock_erp() a where a.id = p_almacen) then
    raise exception 'Elige un almacén activo' using errcode = '22023';
  end if;
  if exists (select 1 from public.conteos_erp c where c.almacen = p_almacen and c.estado in ('abierto', 'contado')) then
    raise exception 'Ya hay un conteo en curso en este almacén: termínalo o anúlalo' using errcode = '22023';
  end if;
  if v_categoria is not null and not exists (
    select 1 from public.productos p where p.categoria = v_categoria and p.activo and p.tipo = 'almacenable'
  ) then
    raise exception 'No hay repuestos activos en la categoría %', v_categoria using errcode = '22023';
  end if;

  -- Congela el saldo bajo el mismo candado que los movimientos de stock.
  perform pg_advisory_xact_lock(202611300002);
  insert into public.conteos_erp (id, almacen, categoria, nota, abierto, abierto_por)
  values (p_id, p_almacen, v_categoria, v_nota, v_momento, auth.uid());
  -- Entran los repuestos con saldo en el almacén y, si hay categoría, todos los activos de ella.
  insert into public.conteo_lineas_erp (conteo_id, producto_id, teorico, costo_promedio)
  select p_id, p.legacy_id, coalesce(s.cantidad, 0), coalesce(s.costo_promedio, 0)
  from public.productos p
  left join public.saldos_stock_erp s on s.producto_id = p.legacy_id and s.almacen = p_almacen
  where p.tipo = 'almacenable'
    and (v_categoria is null or p.categoria = v_categoria)
    and ((s.cantidad is not null and s.cantidad <> 0) or (v_categoria is not null and p.activo));
  return p_id;
end $$;

-- Registra lo contado de un repuesto, buscado por código interno, SKU o código de barras.
-- p_sumar: cada lectura del lector suma la cantidad; si no, la cantidad reemplaza lo contado.
create function public.registrar_conteo_erp(p_conteo uuid, p_codigo text, p_cantidad numeric, p_sumar boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_conteo public.conteos_erp;
  v_producto public.productos;
  v_codigo text := btrim(coalesce(p_codigo, ''));
  v_linea public.conteo_lineas_erp;
  v_saldo record;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_codigo) not between 1 and 250 or p_cantidad is null or p_cantidad < 0
    or p_cantidad > 9999999999 or scale(p_cantidad) > 4 or p_sumar is null then
    raise exception 'Escribe el código y una cantidad de cero o más (hasta 4 decimales)' using errcode = '22023';
  end if;
  select * into v_conteo from public.conteos_erp where id = p_conteo for update;
  if not found then
    raise exception 'Conteo no encontrado' using errcode = '22023';
  end if;
  if v_conteo.estado <> 'abierto' then
    raise exception 'El conteo ya no está abierto' using errcode = '22023';
  end if;
  select * into v_producto from public.productos p
  where p.tipo = 'almacenable'
    and (p.legacy_id = v_codigo or p.sku = upper(v_codigo) or p.codigo_barras = v_codigo)
  order by (p.legacy_id = v_codigo) desc, (p.codigo_barras = v_codigo) desc
  limit 1;
  if not found then
    raise exception 'No hay un repuesto almacenable con el código %', v_codigo using errcode = '22023';
  end if;
  if v_conteo.categoria is not null and v_producto.categoria is distinct from v_conteo.categoria then
    raise exception '% no pertenece a la categoría %', v_producto.nombre, v_conteo.categoria using errcode = '22023';
  end if;

  select * into v_linea from public.conteo_lineas_erp
  where conteo_id = p_conteo and producto_id = v_producto.legacy_id for update;
  if not found then
    -- Repuesto encontrado sin estar en la lista: su teórico es el saldo del kardex al abrir.
    select * into v_saldo from privado.saldo_kardex_a_erp(v_producto.legacy_id, v_conteo.almacen, v_conteo.abierto);
    insert into public.conteo_lineas_erp (conteo_id, producto_id, teorico, costo_promedio)
    values (p_conteo, v_producto.legacy_id, v_saldo.cantidad, v_saldo.costo_promedio)
    returning * into v_linea;
  end if;
  if p_sumar and coalesce(v_linea.contado, 0) + p_cantidad > 9999999999 then
    raise exception 'Cantidad contada fuera de rango' using errcode = '22023';
  end if;
  update public.conteo_lineas_erp set
    contado = case when p_sumar then coalesce(contado, 0) + p_cantidad else p_cantidad end,
    contado_en = now(), contado_por = auth.uid()
  where id = v_linea.id
  returning * into v_linea;
  return jsonb_build_object('producto_id', v_producto.legacy_id, 'nombre', v_producto.nombre,
    'teorico', v_linea.teorico, 'contado', v_linea.contado);
end $$;

-- Cierra la captura. Las líneas sin contar se toman como cero solo si se indica expresamente.
create function public.cerrar_conteo_erp(p_id uuid, p_pendientes_cero boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_conteo public.conteos_erp;
  v_pendientes integer;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_conteo from public.conteos_erp where id = p_id for update;
  if not found then
    raise exception 'Conteo no encontrado' using errcode = '22023';
  end if;
  if v_conteo.estado = 'contado' then return; end if;
  if v_conteo.estado <> 'abierto' then
    raise exception 'El conteo ya no está abierto' using errcode = '22023';
  end if;
  select count(*) into v_pendientes from public.conteo_lineas_erp where conteo_id = p_id and contado is null;
  if v_pendientes > 0 and not coalesce(p_pendientes_cero, false) then
    raise exception 'Faltan contar % repuestos: cuéntalos o confirma que no hay ninguno', v_pendientes
      using errcode = '22023';
  end if;
  update public.conteo_lineas_erp set contado = 0, contado_en = now(), contado_por = auth.uid()
  where conteo_id = p_id and contado is null;
  update public.conteos_erp set estado = 'contado', contado = now(), contado_por = auth.uid() where id = p_id;
end $$;

create function public.anular_conteo_erp(p_id uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_conteo public.conteos_erp;
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo de la anulación' using errcode = '22023';
  end if;
  select * into v_conteo from public.conteos_erp where id = p_id for update;
  if not found then
    raise exception 'Conteo no encontrado' using errcode = '22023';
  end if;
  if v_conteo.estado = 'anulado' then return; end if;
  if v_conteo.estado = 'aprobado' then
    raise exception 'El conteo ya se aprobó: corrige con un nuevo conteo o un ajuste' using errcode = '22023';
  end if;
  update public.conteos_erp set estado = 'anulado', anulado = now(), anulado_por = auth.uid(),
    motivo_anulacion = v_motivo
  where id = p_id;
end $$;

-- Diferencias del conteo contra el saldo congelado. El costo y el valor solo los ve admin.
create function public.conteo_diferencias_erp(p_id uuid)
returns table(producto_id text, nombre text, unidad text, teorico numeric, contado numeric,
  diferencia numeric, costo_promedio numeric, valor_diferencia numeric)
language sql stable security definer set search_path = '' as $$
  select l.producto_id, p.nombre, p.unidad, l.teorico, l.contado,
    case when l.contado is null then null else l.contado - l.teorico end,
    case when privado.rol_sistema() = 'admin' then l.costo_promedio end,
    case when privado.rol_sistema() = 'admin' and l.contado is not null
      then round((l.contado - l.teorico) * l.costo_promedio, 2) end
  from public.conteo_lineas_erp l
  join public.productos p on p.legacy_id = l.producto_id
  where l.conteo_id = p_id and (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
  order by (l.contado is null) desc, abs(coalesce(l.contado - l.teorico, 0)) desc, p.nombre, l.producto_id;
$$;

revoke all on function privado.saldo_kardex_a_erp(text, text, timestamptz),
  public.abrir_conteo_erp(uuid, text, text, text), public.registrar_conteo_erp(uuid, text, numeric, boolean),
  public.cerrar_conteo_erp(uuid, boolean), public.anular_conteo_erp(uuid, text),
  public.conteo_diferencias_erp(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.abrir_conteo_erp(uuid, text, text, text),
  public.registrar_conteo_erp(uuid, text, numeric, boolean), public.cerrar_conteo_erp(uuid, boolean),
  public.anular_conteo_erp(uuid, text), public.conteo_diferencias_erp(uuid)
  to authenticated;
