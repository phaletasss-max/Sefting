-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (18 archivos)
-- 20261202042200_facturacion_interna.sql … 20261203001800_respuesta_cpe.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (exists (select 1 from pg_proc where proname = 'consultar_existencias_sistema')) then
    raise exception 'Falta una migración anterior (20261202042148_consulta_existencias). Aplica primero las migraciones previas.';
  end if;
  if to_regclass('public.documentos_servicio') is not null or to_regclass('public.resultados_mensuales') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261202042200_facturacion_interna.sql
-- ---------------------------------------------------------------------

create table public.documentos_servicio (
  id uuid primary key,
  visita_id uuid not null references public.visitas(id),
  tipo text not null check (tipo in ('constancia','boleta','factura')),
  estado text generated always as (case when tipo = 'constancia' then 'interno' else 'borrador' end) stored,
  creado timestamptz not null default now(),
  creado_por uuid not null references public.perfiles(id),
  placa text not null,
  receptor text not null check (length(receptor) between 2 and 120),
  documento text check (length(documento) <= 32),
  detalle text not null check (length(detalle) between 3 and 1000),
  subtotal numeric(12,2) not null check (subtotal between 0 and 99999999.99),
  impuesto numeric(12,2) not null check (impuesto between 0 and 99999999.99),
  total numeric(12,2) generated always as (subtotal + impuesto) stored,
  check (tipo <> 'factura' or (documento is not null and documento ~ '^[0-9]{11}$'))
);

create index documentos_servicio_visita_creado on public.documentos_servicio (visita_id, creado desc);
create index documentos_servicio_creado on public.documentos_servicio (creado desc);

alter table public.documentos_servicio enable row level security;
revoke all on public.documentos_servicio from public, anon, authenticated, service_role;
grant select on public.documentos_servicio to authenticated;
create policy documentos_servicio_lectura on public.documentos_servicio for select to authenticated
  using ((select privado.rol_sistema()) in ('admin','caja'));
create trigger auditoria_documentos_servicio after insert on public.documentos_servicio
  for each row execute function privado.registrar_auditoria();

create function public.registrar_documento_servicio(
  p_id uuid, p_visita uuid, p_tipo text, p_receptor text, p_documento text,
  p_detalle text, p_subtotal numeric, p_impuesto numeric
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_placa text;
  v_id uuid;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if scale(p_subtotal) > 2 or scale(p_impuesto) > 2 then
    raise exception 'Importe con más de dos decimales' using errcode = '22023';
  end if;
  select ve.placa into strict v_placa
  from public.visitas vi join public.vehiculos ve on ve.id = vi.vehiculo_id
  where vi.id = p_visita;

  insert into public.documentos_servicio
    (id, visita_id, tipo, creado_por, placa, receptor, documento, detalle, subtotal, impuesto)
  values
    (p_id, p_visita, p_tipo, auth.uid(), v_placa, btrim(p_receptor),
     nullif(btrim(p_documento), ''), btrim(p_detalle), p_subtotal, p_impuesto)
  on conflict (id) do nothing returning id into v_id;

  if v_id is null then
    select id into strict v_id from public.documentos_servicio
    where id = p_id and creado_por = auth.uid() and visita_id = p_visita and tipo = p_tipo
      and receptor = btrim(p_receptor) and documento is not distinct from nullif(btrim(p_documento), '')
      and detalle = btrim(p_detalle) and subtotal = p_subtotal and impuesto = p_impuesto;
  end if;
  return v_id;
end $$;
revoke all on function public.registrar_documento_servicio(uuid,uuid,text,text,text,text,numeric,numeric)
  from public, anon, authenticated, service_role;
grant execute on function public.registrar_documento_servicio(uuid,uuid,text,text,text,text,numeric,numeric)
  to authenticated;

-- ---------------------------------------------------------------------
-- 20261203000100_resultados_mensuales.sql
-- ---------------------------------------------------------------------

create table public.resultados_mensuales (
  id uuid primary key default gen_random_uuid(),
  mes date not null unique check (extract(day from mes) = 1),
  ventas_netas numeric(14,2) not null check (ventas_netas between 0 and 999999999999.99),
  costo_ventas numeric(14,2) not null check (costo_ventas between 0 and 999999999999.99),
  gastos_operativos numeric(14,2) not null check (gastos_operativos between 0 and 999999999999.99),
  resultado_operativo numeric(15,2) generated always as (ventas_netas - costo_ventas - gastos_operativos) stored
);

alter table public.resultados_mensuales enable row level security;
revoke all on public.resultados_mensuales from public, anon, authenticated;
grant select, insert, update on public.resultados_mensuales to authenticated;
create policy resultados_mensuales_admin on public.resultados_mensuales
  for all to authenticated
  using ((select privado.rol_sistema()) = 'admin')
  with check ((select privado.rol_sistema()) = 'admin');

create trigger auditoria_resultados_mensuales
  after insert or update on public.resultados_mensuales
  for each row execute function privado.registrar_auditoria();

-- ---------------------------------------------------------------------
-- 20261203000200_mantenimiento_desde_vehiculo.sql
-- ---------------------------------------------------------------------

alter table public.mantenimientos
  alter column visita_id drop not null,
  add constraint mantenimientos_vehiculo_cliente_fkey
    foreign key (vehiculo_id, cliente_id) references public.vehiculos(id, cliente_id);

create function public.programar_mantenimiento_vehiculo(
  vehiculo uuid, visita uuid, detalle text, siguiente_km integer, siguiente_fecha date
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  ficha public.vehiculos;
  origen public.visitas;
  registro uuid;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Operación no autorizada';
  end if;

  if visita is not null then
    select v.* into origen from public.visitas v
      where v.id = visita and v.vehiculo_id = vehiculo and v.estado = 'entregado' for update;
    if not found then raise exception 'Visita entregada no disponible'; end if;
  end if;

  select v.* into ficha from public.vehiculos v where v.id = vehiculo for update;
  if not found then raise exception 'Vehículo no disponible'; end if;

  if visita is null and exists (
    select 1 from public.visitas v where v.vehiculo_id = vehiculo and v.estado = 'entregado'
  ) then
    raise exception 'Selecciona una visita entregada';
  end if;

  if (siguiente_km is not null and siguiente_km <= ficha.kilometraje)
     or (siguiente_fecha is not null and (
       not isfinite(siguiente_fecha) or siguiente_fecha <= (now() at time zone 'America/Lima')::date
     )) then
    raise exception 'El próximo mantenimiento debe ser posterior';
  end if;

  insert into public.mantenimientos (
    visita_id, vehiculo_id, cliente_id, operador_id, descripcion, proximo_km, proxima_fecha
  ) values (
    origen.id, ficha.id, ficha.cliente_id, coalesce(origen.operador_id, auth.uid()),
    trim(detalle), siguiente_km, siguiente_fecha
  ) returning id into registro;
  return registro;
end $$;

create or replace function public.programar_mantenimiento(
  visita uuid, detalle text, siguiente_km integer, siguiente_fecha date
) returns uuid language plpgsql security definer set search_path = '' as $$
declare vehiculo uuid;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Operación no autorizada';
  end if;
  select v.vehiculo_id into vehiculo from public.visitas v where v.id = visita;
  if not found then raise exception 'Visita entregada no disponible'; end if;
  return public.programar_mantenimiento_vehiculo(vehiculo, visita, detalle, siguiente_km, siguiente_fecha);
end $$;

revoke all on function public.programar_mantenimiento_vehiculo(uuid, uuid, text, integer, date)
  from public, anon, authenticated, service_role;
grant execute on function public.programar_mantenimiento_vehiculo(uuid, uuid, text, integer, date)
  to authenticated;

-- ---------------------------------------------------------------------
-- 20261203000300_reutilizar_propietario.sql
-- ---------------------------------------------------------------------

create function privado.normalizar_documento_cliente(valor text) returns text
language sql immutable strict set search_path = '' as $$
  with entrada as (
    select regexp_replace(upper(valor), '^[[:space:]]+|[[:space:]]+$', '', 'g') as texto
  ), partes as (
    select case
        when texto ~ '^D\.?N\.?I\.?' then 8
        when texto ~ '^R\.?U\.?C\.?' then 11
      end as longitud,
      regexp_replace(texto, '^(D\.?N\.?I\.?|R\.?U\.?C\.?)[[:space:]:#-]*', '') as numero
    from entrada
  ), digitos as (
    select longitud, regexp_replace(numero, '[[:space:].-]', '', 'g') as numero
    from partes where numero ~ '^[0-9][-0-9[:space:].]*$'
  )
  select numero from digitos
  where length(numero) in (8, 11) and (longitud is null or length(numero) = longitud);
$$;

revoke all on function privado.normalizar_documento_cliente(text) from public, anon;

alter table public.clientes add column documento_normalizado text
  generated always as (privado.normalizar_documento_cliente(documento)) stored;
create index clientes_documento_normalizado_idx on public.clientes(documento_normalizado)
  where documento_normalizado is not null;

create or replace function public.registrar_vehiculo(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  propietario uuid;
  vehiculo uuid;
  documento text := nullif(trim(p->>'documento'), '');
  documento_clave text := privado.normalizar_documento_cliente(documento);
  coincidencias uuid[];
  hay_inactivos boolean;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Operación no autorizada';
  end if;

  propietario := nullif(p->>'cliente_id', '')::uuid;
  if propietario is not null then
    if not exists (select 1 from public.clientes where id = propietario and activo) then
      raise exception 'Propietario inválido';
    end if;
  elsif documento_clave is not null then
    -- Serialize registrations for this document and retain legacy rows and their links.
    perform pg_advisory_xact_lock(hashtextextended('cliente-documento:' || documento_clave, 0));
    select array_agg(c.id) filter (where c.activo), coalesce(bool_or(not c.activo), false)
    into coincidencias, hay_inactivos
    from public.clientes c where c.documento_normalizado = documento_clave;

    case
      when cardinality(coincidencias) > 1 then
        raise exception using errcode = 'SF001', message = 'El documento corresponde a más de un propietario activo';
      when cardinality(coincidencias) = 1 then
        propietario := coincidencias[1];
      when hay_inactivos then
        raise exception using errcode = 'SF002', message = 'El documento corresponde a un propietario inactivo';
      else
        documento := documento_clave;
    end case;
  end if;

  if propietario is null then
    if coalesce(length(trim(p->>'nombre')), 0) not between 2 and 120 then
      raise exception using errcode = 'SF003', message = 'Nombre del nuevo propietario inválido';
    end if;
    insert into public.clientes(nombre, documento, telefono)
    values(trim(p->>'nombre'), documento, nullif(trim(p->>'telefono'), ''))
    returning id into propietario;
  end if;

  if coalesce(length(trim(p->>'marca')), 0) not between 1 and 80
     or coalesce(length(trim(p->>'modelo')), 0) not between 1 and 80 then
    raise exception 'Vehículo inválido';
  end if;
  insert into public.vehiculos(cliente_id, placa, marca, modelo, kilometraje, anio, color, vin)
  values(propietario, upper(regexp_replace(p->>'placa', '[- ]', '', 'g')), trim(p->>'marca'), trim(p->>'modelo'),
    (p->>'kilometraje')::int, nullif(p->>'anio', '')::int, nullif(p->>'color', ''), nullif(p->>'vin', ''))
  returning id into vehiculo;
  return vehiculo;
end $$;

-- ---------------------------------------------------------------------
-- 20261203000400_ventas_taller.sql
-- ---------------------------------------------------------------------

create table public.ventas_taller (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity unique,
  cotizacion_id uuid not null unique references public.cotizaciones(id),
  visita_id uuid not null unique references public.visitas(id),
  cliente text not null,
  documento text,
  placa text not null,
  subtotal numeric(12,2) not null check (subtotal > 0),
  igv numeric(12,2) not null check (igv >= 0),
  total numeric(12,2) generated always as (subtotal + igv) stored,
  registrada timestamptz not null default now(),
  registrada_por uuid not null references public.perfiles(id)
);

create table public.ventas_taller_items (
  id uuid primary key default gen_random_uuid(),
  venta_id uuid not null references public.ventas_taller(id),
  orden int not null,
  tipo text not null check (tipo in ('servicio','repuesto')),
  descripcion text not null check (length(btrim(descripcion)) between 2 and 1000),
  cantidad numeric(8,3) not null check (cantidad > 0),
  precio_unitario numeric(12,2) not null check (precio_unitario >= 0),
  subtotal numeric(12,2) generated always as (round(cantidad * precio_unitario, 2)) stored,
  unique (venta_id, orden)
);

create table public.ventas_taller_cobros (
  id uuid primary key,
  venta_id uuid not null references public.ventas_taller(id),
  importe numeric(12,2) not null check (importe > 0),
  medio text not null check (medio in ('efectivo','tarjeta','transferencia','billetera')),
  referencia text check (length(referencia) <= 100),
  registrado timestamptz not null default now(),
  registrado_por uuid not null references public.perfiles(id)
);

create index ventas_taller_registrada on public.ventas_taller (registrada desc);
create index ventas_taller_cobros_venta on public.ventas_taller_cobros (venta_id, registrado);
create index ventas_taller_cobros_fecha on public.ventas_taller_cobros (registrado);

do $$
declare tabla text;
begin
  foreach tabla in array array['ventas_taller','ventas_taller_items','ventas_taller_cobros'] loop
    execute format('alter table public.%I enable row level security', tabla);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', tabla);
    execute format('grant select on public.%I to authenticated', tabla);
    execute format('create policy lectura_ventas_taller on public.%I for select to authenticated using ((select privado.rol_sistema()) in (''admin'',''vendedor'',''caja''))', tabla);
    execute format('create trigger auditoria_ventas_taller after insert on public.%I for each row execute function privado.registrar_auditoria()', tabla);
  end loop;
end $$;

create view public.resumen_ventas_taller with (security_invoker = true) as
select v.*, c.cobrado, v.total - c.cobrado as saldo
from public.ventas_taller v
cross join lateral (
  select coalesce(sum(importe), 0) as cobrado
  from public.ventas_taller_cobros where venta_id = v.id
) c;
revoke all on public.resumen_ventas_taller from public, anon, authenticated, service_role;
grant select on public.resumen_ventas_taller to authenticated;

create view public.cotizaciones_para_venta with (security_invoker = true) as
select q.visita_id, q.descripcion, q.subtotal, q.igv, q.total, q.creada,
  v.placa, c.nombre as cliente
from public.cotizaciones q
join public.visitas vi on vi.id = q.visita_id
join public.vehiculos v on v.id = vi.vehiculo_id
join public.clientes c on c.id = vi.cliente_id
where vi.estado in ('aprobado','en_proceso','listo','entregado') and q.subtotal > 0
  and not exists (select 1 from public.ventas_taller vt where vt.visita_id = vi.id);
revoke all on public.cotizaciones_para_venta from public, anon, authenticated, service_role;
grant select on public.cotizaciones_para_venta to authenticated;

create function public.crear_venta_taller(p_visita uuid, p_items jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_visita public.visitas;
  v_cotizacion public.cotizaciones;
  v_venta uuid;
  v_item jsonb;
  v_posicion bigint;
  v_subtotal numeric;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;

  select * into strict v_visita from public.visitas where id = p_visita for update;
  select id into v_venta from public.ventas_taller where visita_id = p_visita;
  if found then return v_venta; end if;

  if v_visita.estado not in ('aprobado','en_proceso','listo','entregado') then
    raise exception 'La cotización requiere aprobación' using errcode = '22023';
  end if;
  select * into strict v_cotizacion from public.cotizaciones where visita_id = p_visita for share;
  if v_cotizacion.subtotal <= 0 then
    raise exception 'La cotización requiere un importe positivo' using errcode = '22023';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Detalle de venta inválido' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) not between 1 and 20 then
    raise exception 'Registra entre 1 y 20 líneas' using errcode = '22023';
  end if;

  insert into public.ventas_taller (cotizacion_id, visita_id, cliente, documento, placa, subtotal, igv, registrada_por)
  select v_cotizacion.id, p_visita, c.nombre, c.documento, v.placa, v_cotizacion.subtotal, v_cotizacion.igv, auth.uid()
  from public.vehiculos v join public.clientes c on c.id = v.cliente_id
  where v.id = v_visita.vehiculo_id and c.id = v_visita.cliente_id
  returning id into strict v_venta;

  for v_item, v_posicion in select value, ordinality from jsonb_array_elements(p_items) with ordinality loop
    if coalesce(v_item->>'tipo', '') not in ('servicio','repuesto')
      or coalesce(length(btrim(v_item->>'descripcion')), 0) not between 2 and 1000
      or coalesce(v_item->>'cantidad', '') !~ '^[0-9]{1,5}(\.[0-9]{1,3})?$'
      or coalesce(v_item->>'precio', '') !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$' then
      raise exception 'Detalle de venta inválido' using errcode = '22023';
    end if;
    insert into public.ventas_taller_items (venta_id, orden, tipo, descripcion, cantidad, precio_unitario)
    values (v_venta, v_posicion::int, v_item->>'tipo', btrim(v_item->>'descripcion'),
      (v_item->>'cantidad')::numeric, (v_item->>'precio')::numeric);
  end loop;

  select sum(subtotal) into v_subtotal from public.ventas_taller_items where venta_id = v_venta;
  if v_subtotal <> v_cotizacion.subtotal then
    raise exception 'El detalle debe sumar el subtotal aprobado' using errcode = '22023';
  end if;
  return v_venta;
end $$;

create function public.registrar_cobro_taller(
  p_id uuid, p_venta uuid, p_importe numeric, p_medio text, p_referencia text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_total numeric;
  v_pagado numeric;
  v_cobro public.ventas_taller_cobros;
  v_referencia text := nullif(btrim(p_referencia), '');
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;

  if p_id is null or p_importe is null or p_importe <= 0 or scale(p_importe) > 2
    or coalesce(p_medio, '') not in ('efectivo','tarjeta','transferencia','billetera')
    or length(v_referencia) > 100 then
    raise exception 'Cobro inválido' using errcode = '22023';
  end if;

  select total into strict v_total from public.ventas_taller where id = p_venta for update;
  select * into v_cobro from public.ventas_taller_cobros where id = p_id;
  if found then
    if v_cobro.venta_id = p_venta and v_cobro.importe = p_importe and v_cobro.medio = p_medio
      and v_cobro.registrado_por = auth.uid()
      and v_cobro.referencia is not distinct from v_referencia then
      return p_id;
    end if;
    raise exception 'El identificador ya corresponde a otro cobro' using errcode = '22023';
  end if;

  select coalesce(sum(importe), 0) into v_pagado from public.ventas_taller_cobros where venta_id = p_venta;
  if p_importe > v_total - v_pagado then
    raise exception 'El cobro excede el saldo' using errcode = '22023';
  end if;
  insert into public.ventas_taller_cobros (id, venta_id, importe, medio, referencia, registrado_por)
  values (p_id, p_venta, p_importe, p_medio, v_referencia, auth.uid());
  return p_id;
end $$;

create function public.indicadores_ventas_taller() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_mes timestamp := date_trunc('month', now() at time zone 'America/Lima');
  v_desde timestamptz := v_mes at time zone 'America/Lima';
  v_hasta timestamptz := (v_mes + interval '1 month') at time zone 'America/Lima';
  v_anterior timestamptz := (v_mes - interval '1 month') at time zone 'America/Lima';
  v_anio timestamptz := date_trunc('year', v_mes) at time zone 'America/Lima';
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','vendedor','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return (select jsonb_build_object(
    'ventas_mes', coalesce(sum(v.total) filter (where v.registrada >= v_desde and v.registrada < v_hasta), 0),
    'ventas_mes_anterior', coalesce(sum(v.total) filter (where v.registrada >= v_anterior and v.registrada < v_desde), 0),
    'ventas_anio', coalesce(sum(v.total) filter (where v.registrada >= v_anio and v.registrada < v_hasta), 0),
    'cobros_mes', (select coalesce(sum(importe), 0) from public.ventas_taller_cobros where registrado >= v_desde and registrado < v_hasta),
    'saldo_pendiente', coalesce(sum(v.total), 0) - (select coalesce(sum(importe), 0) from public.ventas_taller_cobros)
  ) from public.ventas_taller v);
end $$;

revoke all on function public.crear_venta_taller(uuid,jsonb),
  public.registrar_cobro_taller(uuid,uuid,numeric,text,text), public.indicadores_ventas_taller()
  from public, anon, authenticated, service_role;
grant execute on function public.crear_venta_taller(uuid,jsonb),
  public.registrar_cobro_taller(uuid,uuid,numeric,text,text), public.indicadores_ventas_taller()
  to authenticated;

-- ---------------------------------------------------------------------
-- 20261203000500_stock_operativo.sql
-- ---------------------------------------------------------------------

create table public.stock_operativo_saldos (
  producto_id text not null references public.productos(legacy_id),
  almacen text not null,
  ajuste_neto numeric(18,4) not null default 0,
  primary key (producto_id, almacen)
);

create table public.movimientos_stock_erp (
  id uuid primary key default gen_random_uuid(),
  producto_id text not null references public.productos(legacy_id),
  almacen text not null,
  variacion numeric(14,4) not null check (variacion <> 0),
  tipo text not null check (tipo in ('compra', 'venta', 'devolucion', 'ajuste')),
  referencia uuid not null,
  registrado timestamptz not null default now(),
  registrado_por uuid not null references public.perfiles(id)
);

create index movimientos_stock_erp_fecha_idx on public.movimientos_stock_erp (registrado desc, id desc);
create index movimientos_stock_erp_producto_idx on public.movimientos_stock_erp (producto_id, almacen, registrado desc);

alter table public.stock_operativo_saldos enable row level security;
alter table public.movimientos_stock_erp enable row level security;
revoke all on public.stock_operativo_saldos, public.movimientos_stock_erp
  from public, anon, authenticated, service_role;

create trigger auditoria_movimientos_stock_erp after insert on public.movimientos_stock_erp
  for each row execute function privado.registrar_auditoria();

create function privado.almacenes_stock_erp() returns table(id text)
language sql stable set search_path = '' as $$
  with almacenes as (
    select almacen_legacy_id as id from public.existencias where length(btrim(almacen_legacy_id)) > 0
    union
    select almacen from public.stock_operativo_saldos
  )
  select id from almacenes
  union all
  select 'principal'::text where not exists (select 1 from almacenes);
$$;

create function public.almacenes_stock_erp() returns table(id text)
language sql stable security definer set search_path = '' as $$
  select a.id from privado.almacenes_stock_erp() a
  where (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
  order by a.id;
$$;

-- Reject changes to the opening snapshot of a live product and warehouse.
-- Idempotent imports of unchanged rows keep working once operations have begun.
create function privado.proteger_apertura_stock_erp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old is not distinct from new then return new; end if;
  if tg_op = 'INSERT' and exists (
    select 1 from public.existencias e where e.legacy_id = new.legacy_id
      and e.producto_legacy_id = new.producto_legacy_id and e.almacen_legacy_id = new.almacen_legacy_id
      and e.fisico = new.fisico
  ) then return new; end if;

  perform p.legacy_id from public.productos p
  where p.legacy_id = any(array[
    case when tg_op <> 'INSERT' then old.producto_legacy_id end,
    case when tg_op <> 'DELETE' then new.producto_legacy_id end
  ]) order by p.legacy_id collate "C" for no key update;

  if (tg_op <> 'INSERT' and exists (
    select 1 from public.stock_operativo_saldos s
    where s.producto_id = old.producto_legacy_id and s.almacen = old.almacen_legacy_id
  )) or (tg_op <> 'DELETE' and exists (
    select 1 from public.stock_operativo_saldos s
    where s.producto_id = new.producto_legacy_id and s.almacen = new.almacen_legacy_id
  )) then
    raise exception 'La apertura de un repuesto con movimientos no se puede volver a importar' using errcode = '22023';
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

create trigger proteger_apertura_stock_erp before insert or update or delete on public.existencias
  for each row execute function privado.proteger_apertura_stock_erp();

create function privado.mover_stock_erp(
  p_producto text, p_almacen text, p_delta numeric, p_tipo text, p_referencia uuid
) returns uuid language plpgsql set search_path = '' as $$
declare
  saldo_apertura numeric;
  ajuste_nuevo numeric;
  id_movimiento uuid;
begin
  if p_referencia is null or auth.uid() is null or p_delta is null or p_delta = 0
    or abs(p_delta) > 9999999999.9999 or scale(p_delta) > 4
    or coalesce(p_tipo, '') not in ('compra', 'venta', 'devolucion', 'ajuste')
    or (p_tipo = 'venta' and p_delta >= 0)
    or (p_tipo in ('compra', 'devolucion') and p_delta <= 0) then
    raise exception 'Movimiento de stock inválido' using errcode = '22023';
  end if;

  -- The legacy importer takes this same advisory lock in exclusive mode.
  perform pg_advisory_xact_lock_shared(202611300002);
  perform legacy_id from public.productos
  where legacy_id = p_producto and (p_tipo = 'devolucion' or (activo and tipo = 'almacenable')) for no key update;
  if not found then
    raise exception 'Repuesto almacenable no disponible' using errcode = '22023';
  end if;
  if not exists (select 1 from privado.almacenes_stock_erp() a where a.id = p_almacen) then
    raise exception 'Almacén no disponible' using errcode = '22023';
  end if;

  select coalesce(sum(fisico), 0) into saldo_apertura from public.existencias
  where producto_legacy_id = p_producto and almacen_legacy_id = p_almacen;

  insert into public.stock_operativo_saldos as s (producto_id, almacen, ajuste_neto)
  values (p_producto, p_almacen, p_delta)
  on conflict (producto_id, almacen) do update set ajuste_neto = s.ajuste_neto + excluded.ajuste_neto
  returning ajuste_neto into ajuste_nuevo;

  if p_delta < 0 and saldo_apertura + ajuste_nuevo < 0 then
    raise exception 'Stock insuficiente' using errcode = '22023';
  end if;

  insert into public.movimientos_stock_erp (producto_id, almacen, variacion, tipo, referencia, registrado_por)
  values (p_producto, p_almacen, p_delta, p_tipo, p_referencia, auth.uid())
  returning id into id_movimiento;
  return id_movimiento;
end $$;

create function public.ajustar_stock_erp(
  p_id uuid, p_producto text, p_almacen text, p_delta numeric
) returns uuid language plpgsql security definer set search_path = '' as $$
declare existente public.movimientos_stock_erp;
begin
  if (select privado.rol_sistema()) is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null then raise exception 'Movimiento de stock inválido' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('ajuste-stock:' || p_id::text, 0));
  select * into existente from public.movimientos_stock_erp where tipo = 'ajuste' and referencia = p_id;
  if found then
    if existente.producto_id = p_producto and existente.almacen = p_almacen
      and existente.variacion = p_delta and existente.registrado_por = auth.uid() then
      return existente.id;
    end if;
    raise exception 'La referencia corresponde a otro ajuste' using errcode = '22023';
  end if;
  return privado.mover_stock_erp(p_producto, p_almacen, p_delta, 'ajuste', p_id);
end $$;

create unique index movimientos_stock_erp_ajuste_una_vez_idx on public.movimientos_stock_erp (referencia)
  where tipo = 'ajuste';

create function privado.buscar_stock_erp(p_termino text, p_solo_vendible boolean)
returns table(producto_id text, nombre text, unidad text, almacen text, existencia numeric, precio numeric)
language sql stable set search_path = '' as $$
  with productos as (
    select p.legacy_id, p.nombre, p.unidad, round(p.precio_minorista, 2) as precio from public.productos p
    where (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
      and p.activo and p.tipo = 'almacenable' and length(btrim(p.nombre)) > 0
      and (not p_solo_vendible or round(p.precio_minorista, 2) between 0.01 and 999999.99)
      and coalesce(length(p_termino), 0) <= 80
      and (coalesce(btrim(p_termino), '') = ''
        or strpos(lower(p.legacy_id), lower(btrim(p_termino))) > 0
        or strpos(lower(p.nombre), lower(btrim(p_termino))) > 0
        or strpos(lower(p.marca), lower(btrim(p_termino))) > 0)
    order by (p.legacy_id = btrim(p_termino)) desc nulls last, p.nombre, p.legacy_id
    limit case when p_solo_vendible then null else 30 end
  )
  select p.legacy_id, p.nombre, p.unidad, a.id, saldo.existencia, p.precio
  from productos p cross join privado.almacenes_stock_erp() a
  left join public.stock_operativo_saldos s on s.producto_id = p.legacy_id and s.almacen = a.id
  cross join lateral (
    select coalesce((select sum(e.fisico) from public.existencias e
      where e.producto_legacy_id = p.legacy_id and e.almacen_legacy_id = a.id), 0)
      + coalesce(s.ajuste_neto, 0) as existencia
  ) saldo
  where not p_solo_vendible or saldo.existencia >= 0.001
  order by (p.legacy_id = btrim(p_termino)) desc nulls last, p.nombre, p.legacy_id, a.id
  limit case when p_solo_vendible then 40 else null end;
$$;

create function public.buscar_stock_erp(p_termino text)
returns table(producto_id text, nombre text, unidad text, almacen text, existencia numeric)
language sql stable security definer set search_path = '' as $$
  select producto_id, nombre, unidad, almacen, existencia
  from privado.buscar_stock_erp(p_termino, false);
$$;

create function public.kardex_stock_erp(p_termino text, p_almacen text, p_pagina integer)
returns table(id uuid, producto text, unidad text, almacen text, variacion numeric, tipo text, referencia uuid, registrado timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.id, p.nombre, p.unidad, m.almacen, m.variacion, m.tipo, m.referencia, m.registrado
  from public.movimientos_stock_erp m join public.productos p on p.legacy_id = m.producto_id
  where (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
    and (coalesce(p_almacen, '') = '' or m.almacen = p_almacen)
    and coalesce(length(p_termino), 0) <= 80
    and (coalesce(btrim(p_termino), '') = ''
      or strpos(lower(p.nombre), lower(btrim(p_termino))) > 0
      or strpos(lower(p.legacy_id), lower(btrim(p_termino))) > 0
      or m.referencia::text = btrim(p_termino))
  order by m.registrado desc, m.id desc limit 26 offset ((greatest(1, least(coalesce(p_pagina, 1), 1000)) - 1) * 25);
$$;

create or replace function public.consultar_existencias_sistema(termino text, pagina integer)
returns table(nombre text, categoria text, marca text, unidad text, existencia numeric)
language sql stable security definer set search_path = '' as $$
  select p.nombre, p.categoria, p.marca, p.unidad,
    coalesce((select sum(e.fisico) from public.existencias e where e.producto_legacy_id = p.legacy_id), 0)
      + coalesce((select sum(s.ajuste_neto) from public.stock_operativo_saldos s where s.producto_id = p.legacy_id), 0)
  from public.productos p
  where (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
    and p.tipo = 'almacenable' and length(trim(p.nombre)) > 0
    and coalesce(length(termino), 0) <= 80
    and (coalesce(trim(termino), '') = ''
      or strpos(lower(p.nombre), lower(trim(termino))) > 0
      or strpos(lower(p.marca), lower(trim(termino))) > 0)
  order by p.nombre, p.legacy_id
  limit 26 offset ((greatest(1, least(coalesce(pagina, 1), 1000)) - 1) * 25);
$$;

revoke all on function privado.almacenes_stock_erp(), privado.proteger_apertura_stock_erp(), privado.buscar_stock_erp(text, boolean),
  privado.mover_stock_erp(text, text, numeric, text, uuid), public.almacenes_stock_erp(),
  public.ajustar_stock_erp(uuid, text, text, numeric), public.buscar_stock_erp(text),
  public.kardex_stock_erp(text, text, integer) from public, anon, authenticated, service_role;
grant execute on function public.almacenes_stock_erp(), public.ajustar_stock_erp(uuid, text, text, numeric),
  public.buscar_stock_erp(text), public.kardex_stock_erp(text, text, integer) to authenticated;

-- ---------------------------------------------------------------------
-- 20261203000600_compras_erp.sql
-- ---------------------------------------------------------------------

create table public.proveedores_erp (
  id uuid primary key,
  nombre text not null check (length(nombre) between 2 and 120),
  ruc text unique check (ruc ~ '^[0-9]{11}$'),
  contacto text check (length(contacto) <= 120),
  creado_por uuid not null references public.perfiles(id),
  creado_en timestamptz not null default now()
);

create table public.compras_erp (
  id uuid primary key,
  numero bigint generated always as identity unique,
  proveedor_id uuid not null references public.proveedores_erp(id),
  proveedor_nombre text not null,
  total numeric(14,2) not null default 0 check (total >= 0),
  creada_por uuid not null references public.perfiles(id),
  creada_en timestamptz not null default now(),
  recibida_en timestamptz,
  recibida_por uuid references public.perfiles(id),
  referencia_proveedor text check (length(referencia_proveedor) <= 100),
  vence date check (isfinite(vence)),
  unique (proveedor_id, referencia_proveedor)
);

create table public.lineas_compra_erp (
  id uuid primary key default gen_random_uuid(),
  compra_id uuid not null references public.compras_erp(id),
  orden integer not null,
  producto text not null references public.productos(legacy_id),
  producto_nombre text not null,
  almacen text not null,
  cantidad numeric(8,3) not null check (cantidad > 0),
  costo_unitario numeric(10,2) not null check (costo_unitario > 0),
  subtotal numeric(14,2) generated always as (round(cantidad * costo_unitario,2)) stored,
  unique (compra_id, orden),
  unique (compra_id, producto, almacen)
);

create table public.pagos_proveedor_erp (
  id uuid primary key,
  compra_id uuid not null references public.compras_erp(id),
  importe numeric(14,2) not null check (importe > 0),
  medio text not null check (medio in ('efectivo','transferencia','tarjeta','billetera')),
  referencia text check (length(referencia) <= 100),
  registrado_por uuid not null references public.perfiles(id),
  registrado_en timestamptz not null default now()
);

create index pagos_proveedor_erp_compra_idx on public.pagos_proveedor_erp(compra_id, registrado_en desc);
create index compras_erp_creada_idx on public.compras_erp(creada_en desc, numero desc);
create index compras_erp_recibida_idx on public.compras_erp(recibida_en desc, numero desc) where recibida_en is not null;

do $$
declare tabla text;
begin
  foreach tabla in array array['proveedores_erp','compras_erp','lineas_compra_erp','pagos_proveedor_erp'] loop
    execute format('alter table public.%I enable row level security', tabla);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', tabla);
    execute format('grant select on public.%I to authenticated', tabla);
    execute format('create trigger auditoria_compras_erp after insert or update on public.%I for each row execute function privado.registrar_auditoria()', tabla);
  end loop;
end $$;

create policy proveedores_lectura on public.proveedores_erp for select to authenticated
  using ((select privado.rol_sistema()) = 'admin');
create policy compras_lectura on public.compras_erp for select to authenticated
  using ((select privado.rol_sistema()) = 'admin' or ((select privado.rol_sistema()) = 'caja' and recibida_en is not null));
create policy lineas_compra_lectura on public.lineas_compra_erp for select to authenticated
  using (exists (select 1 from public.compras_erp c where c.id = compra_id));
create policy pagos_proveedor_lectura on public.pagos_proveedor_erp for select to authenticated
  using ((select privado.rol_sistema()) in ('admin','caja'));

create view public.resumen_cxp_erp with (security_invoker = true) as
select c.id, c.numero, c.proveedor_nombre, c.total, c.recibida_en, c.referencia_proveedor, c.vence,
  coalesce(p.pagado, 0) as pagado, c.total - coalesce(p.pagado,0) as saldo
from public.compras_erp c
left join lateral (
  select sum(importe) as pagado from public.pagos_proveedor_erp where compra_id = c.id
) p on true
where c.recibida_en is not null;

revoke all on public.resumen_cxp_erp from public, anon, authenticated, service_role;
grant select on public.resumen_cxp_erp to authenticated;

create function public.crear_proveedor_erp(p_id uuid, p_nombre text, p_ruc text, p_contacto text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_nombre text := btrim(p_nombre);
  v_ruc text := nullif(btrim(p_ruc),'');
  v_contacto text := nullif(btrim(p_contacto),'');
begin
  if coalesce(privado.rol_sistema(),'') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or coalesce(length(v_nombre),0) not between 2 and 120
     or (v_ruc is not null and v_ruc !~ '^[0-9]{11}$') or length(v_contacto) > 120 then
    raise exception 'Proveedor inválido' using errcode = '22023';
  end if;
  insert into public.proveedores_erp(id,nombre,ruc,contacto,creado_por)
  values(p_id,v_nombre,v_ruc,v_contacto,auth.uid()) on conflict(id) do nothing;
  if not found and not exists (
    select 1 from public.proveedores_erp p where p.id = p_id and p.creado_por = auth.uid()
      and p.nombre = v_nombre and p.ruc is not distinct from v_ruc and p.contacto is not distinct from v_contacto
  ) then
    raise exception 'La solicitud ya se usó para otro proveedor' using errcode = '22023';
  end if;
  return p_id;
end $$;

create function public.crear_compra_erp(p_id uuid, p_proveedor uuid, p_lineas jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_proveedor text;
  v_linea jsonb;
  v_posicion bigint;
  v_producto text;
  v_nombre text;
  v_almacen text;
  v_total numeric;
  v_existente boolean;
begin
  if coalesce(privado.rol_sistema(),'') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or p_proveedor is null or jsonb_typeof(p_lineas) is distinct from 'array' then
    raise exception 'Orden inválida' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lineas) not between 1 and 20 then
    raise exception 'Registra entre una y veinte líneas' using errcode = '22023';
  end if;
  select nombre into v_proveedor from public.proveedores_erp where id = p_proveedor;
  if not found then
    raise exception 'Proveedor no encontrado' using errcode = '22023';
  end if;

  insert into public.compras_erp(id,proveedor_id,proveedor_nombre,creada_por)
  values(p_id,p_proveedor,v_proveedor,auth.uid()) on conflict(id) do nothing;
  v_existente := not found;
  if v_existente and not exists (
    select 1 from public.compras_erp c where c.id = p_id and c.proveedor_id = p_proveedor and c.creada_por = auth.uid()
      and (select count(*) from public.lineas_compra_erp l where l.compra_id = p_id) = jsonb_array_length(p_lineas)
  ) then
    raise exception 'La solicitud ya se usó para otra orden' using errcode = '22023';
  end if;

  for v_linea,v_posicion in select value,ordinality from jsonb_array_elements(p_lineas) with ordinality loop
    v_producto := v_linea->>'producto';
    v_almacen := v_linea->>'almacen';
    if coalesce(length(v_producto),0) = 0 or coalesce(length(v_almacen),0) = 0
      or coalesce(v_linea->>'cantidad','') !~ '^[0-9]{1,5}(\.[0-9]{1,3})?$'
      or coalesce(v_linea->>'costo','') !~ '^[0-9]{1,8}(\.[0-9]{1,2})?$' then
      raise exception 'Línea de compra inválida' using errcode = '22023';
    end if;
    if (v_linea->>'cantidad')::numeric <= 0 or (v_linea->>'costo')::numeric <= 0 then
      raise exception 'Cantidad y costo deben ser positivos' using errcode = '22023';
    end if;
    if v_existente then
      if not exists (
        select 1 from public.lineas_compra_erp l where l.compra_id = p_id and l.orden = v_posicion
          and l.producto = v_producto and l.almacen = v_almacen
          and l.cantidad = (v_linea->>'cantidad')::numeric and l.costo_unitario = (v_linea->>'costo')::numeric
      ) then
        raise exception 'La solicitud ya se usó para otra orden' using errcode = '22023';
      end if;
    else
      select p.nombre into v_nombre from public.productos p where p.legacy_id = v_producto and p.activo and p.tipo = 'almacenable';
      if not found or not exists (select 1 from public.almacenes_stock_erp() a where a.id = v_almacen) then
        raise exception 'Producto o almacén no disponible' using errcode = '22023';
      end if;
      insert into public.lineas_compra_erp(compra_id,orden,producto,producto_nombre,almacen,cantidad,costo_unitario)
      values(p_id,v_posicion::int,v_producto,v_nombre,v_almacen,(v_linea->>'cantidad')::numeric,(v_linea->>'costo')::numeric);
    end if;
  end loop;

  if not v_existente then
    select sum(subtotal) into v_total from public.lineas_compra_erp where compra_id = p_id;
    if v_total <= 0 then
      raise exception 'El importe de la orden debe ser positivo' using errcode = '22023';
    end if;
    update public.compras_erp set total = v_total where id = p_id;
  end if;
  return p_id;
end $$;

create function public.recibir_compra_erp(p_compra uuid, p_referencia text, p_vence date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_compra public.compras_erp;
  v_linea public.lineas_compra_erp;
  v_referencia text := nullif(upper(btrim(p_referencia)),'');
begin
  if coalesce(privado.rol_sistema(),'') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_referencia) > 100 or (p_vence is not null and not isfinite(p_vence)) then
    raise exception 'Referencia o vencimiento inválido' using errcode = '22023';
  end if;
  select * into v_compra from public.compras_erp where id = p_compra for update;
  if not found then
    raise exception 'Orden no encontrada' using errcode = '22023';
  end if;
  if v_compra.recibida_en is not null then
    if v_compra.referencia_proveedor is distinct from v_referencia or v_compra.vence is distinct from p_vence then
      raise exception 'La orden ya se recibió con otros datos' using errcode = '22023';
    end if;
    return p_compra;
  end if;

  update public.compras_erp set recibida_en = now(), recibida_por = auth.uid(),
    referencia_proveedor = v_referencia, vence = p_vence where id = p_compra;
  for v_linea in select * from public.lineas_compra_erp where compra_id = p_compra order by producto collate "C", almacen collate "C", orden loop
    perform privado.mover_stock_erp(v_linea.producto,v_linea.almacen,v_linea.cantidad,'compra',p_compra);
  end loop;
  return p_compra;
end $$;

create function public.pagar_compra_erp(p_id uuid, p_compra uuid, p_importe numeric, p_medio text, p_referencia text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_compra public.compras_erp;
  v_pago public.pagos_proveedor_erp;
  v_saldo numeric;
  v_referencia text := nullif(btrim(p_referencia),'');
begin
  if coalesce(privado.rol_sistema(),'') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or p_importe is null or p_importe <= 0 or p_importe > 999999999999.99 or scale(p_importe) > 2
    or coalesce(p_medio,'') not in ('efectivo','tarjeta','transferencia','billetera') or length(v_referencia) > 100 then
    raise exception 'Pago inválido' using errcode = '22023';
  end if;

  select * into v_compra from public.compras_erp where id = p_compra for update;
  if not found or v_compra.recibida_en is null then
    raise exception 'La orden debe estar recibida' using errcode = '22023';
  end if;
  select * into v_pago from public.pagos_proveedor_erp where id = p_id;
  if found then
    if v_pago.compra_id = p_compra and v_pago.importe = p_importe and v_pago.medio = p_medio
      and v_pago.referencia is not distinct from v_referencia and v_pago.registrado_por = auth.uid() then
      return p_id;
    end if;
    raise exception 'La solicitud ya se usó para otro pago' using errcode = '22023';
  end if;

  select v_compra.total - coalesce(sum(importe),0) into v_saldo
    from public.pagos_proveedor_erp where compra_id = p_compra;
  if p_importe > v_saldo then
    raise exception 'El pago excede el saldo' using errcode = '22023';
  end if;
  insert into public.pagos_proveedor_erp(id,compra_id,importe,medio,referencia,registrado_por)
  values(p_id,p_compra,p_importe,p_medio,v_referencia,auth.uid());
  return p_id;
end $$;

revoke all on function public.crear_proveedor_erp(uuid,text,text,text), public.crear_compra_erp(uuid,uuid,jsonb),
  public.recibir_compra_erp(uuid,text,date), public.pagar_compra_erp(uuid,uuid,numeric,text,text)
  from public, anon, authenticated, service_role;
grant execute on function public.crear_proveedor_erp(uuid,text,text,text), public.crear_compra_erp(uuid,uuid,jsonb),
  public.recibir_compra_erp(uuid,text,date), public.pagar_compra_erp(uuid,uuid,numeric,text,text)
  to authenticated;

-- ---------------------------------------------------------------------
-- 20261203000700_caja_erp.sql
-- ---------------------------------------------------------------------

create table public.caja_turnos (
  id uuid primary key,
  operador_id uuid not null references public.perfiles(id),
  apertura numeric(12,2) not null check (apertura >= 0),
  abierta timestamptz not null default now(),
  cerrada timestamptz,
  cerrada_por uuid references public.perfiles(id),
  efectivo_esperado_cierre numeric,
  efectivo_contado numeric(12,2) check (efectivo_contado >= 0),
  diferencia numeric generated always as (efectivo_contado - efectivo_esperado_cierre) stored,
  check (
    (cerrada is null and cerrada_por is null and efectivo_contado is null and efectivo_esperado_cierre is null)
    or (cerrada is not null and cerrada_por is not null and efectivo_contado is not null and efectivo_esperado_cierre is not null)
  )
);

create unique index caja_turnos_uno_abierto on public.caja_turnos (operador_id) where cerrada is null;
create index caja_turnos_recientes on public.caja_turnos (abierta desc, id);

create table public.caja_movimientos (
  id uuid primary key,
  turno_id uuid not null references public.caja_turnos(id),
  tipo text not null check (tipo in ('ingreso','retiro')),
  importe numeric(12,2) not null check (importe > 0),
  concepto text not null check (length(concepto) between 3 and 200),
  registrado timestamptz not null default now(),
  registrado_por uuid not null references public.perfiles(id)
);

create index caja_movimientos_turno on public.caja_movimientos (turno_id, registrado desc);
alter table public.ventas_taller_cobros add column turno_caja_id uuid references public.caja_turnos(id);
create index ventas_taller_cobros_turno_caja on public.ventas_taller_cobros (turno_caja_id) where turno_caja_id is not null;

alter table public.caja_turnos enable row level security;
alter table public.caja_movimientos enable row level security;
revoke all on public.caja_turnos, public.caja_movimientos from public, anon, authenticated, service_role;
grant select on public.caja_turnos, public.caja_movimientos to authenticated;

create policy lectura_turnos_caja on public.caja_turnos for select to authenticated using (
  (select privado.rol_sistema()) = 'admin'
  or ((select privado.rol_sistema()) = 'caja' and operador_id = (select auth.uid()))
);
create policy lectura_movimientos_caja on public.caja_movimientos for select to authenticated using (
  exists (select 1 from public.caja_turnos t where t.id = turno_id)
);

create trigger auditoria_caja_turnos after insert or update on public.caja_turnos
  for each row execute function privado.registrar_auditoria();
create trigger auditoria_caja_movimientos after insert on public.caja_movimientos
  for each row execute function privado.registrar_auditoria();

create view public.resumen_turnos_caja with (security_invoker = true) as
select t.*, p.nombre as operador,
  cobros.efectivo as cobros_efectivo, cobros.otros as cobros_otros_medios,
  cobros.cantidad as cantidad_cobros,
  mov.ingresos as ingresos_efectivo, mov.retiros as retiros_efectivo,
  mov.cantidad as cantidad_movimientos,
  coalesce(t.efectivo_esperado_cierre, t.apertura + cobros.efectivo + mov.ingresos - mov.retiros) as efectivo_esperado
from public.caja_turnos t
join public.perfiles p on p.id = t.operador_id
cross join lateral (
  select coalesce(sum(importe) filter (where medio = 'efectivo'), 0) as efectivo,
    coalesce(sum(importe) filter (where medio <> 'efectivo'), 0) as otros,
    count(*) as cantidad
  from public.ventas_taller_cobros c where c.turno_caja_id = t.id
) cobros
cross join lateral (
  select coalesce(sum(importe) filter (where tipo = 'ingreso'), 0) as ingresos,
    coalesce(sum(importe) filter (where tipo = 'retiro'), 0) as retiros,
    count(*) as cantidad
  from public.caja_movimientos m where m.turno_id = t.id
) mov;
revoke all on public.resumen_turnos_caja from public, anon, authenticated, service_role;
grant select on public.resumen_turnos_caja to authenticated;

create function privado.bloquear_caja(p_operador uuid) returns void
language sql set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('sefting.caja:' || p_operador::text, 0));
$$;
revoke all on function privado.bloquear_caja(uuid) from public, anon, authenticated, service_role;

create function privado.asignar_turno_a_cobro() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.bloquear_caja(new.registrado_por);
  select id into new.turno_caja_id from public.caja_turnos
  where operador_id = new.registrado_por and cerrada is null;
  return new;
end $$;
revoke all on function privado.asignar_turno_a_cobro() from public, anon, authenticated, service_role;
create trigger asignar_turno_caja_a_cobro before insert on public.ventas_taller_cobros
  for each row execute function privado.asignar_turno_a_cobro();

create function public.abrir_turno_caja(p_id uuid, p_apertura numeric) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_operador uuid := auth.uid();
  v_resultado public.caja_turnos;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or p_apertura is null or p_apertura not between 0 and 9999999999.99 or scale(p_apertura) > 2 then
    raise exception 'Efectivo de apertura inválido' using errcode = '22023';
  end if;

  perform privado.bloquear_caja(v_operador);
  select * into v_resultado from public.caja_turnos where id = p_id;
  if found then
    if v_resultado.operador_id = v_operador and v_resultado.apertura = p_apertura then
      return p_id;
    end if;
    raise exception 'Identificador de apertura ya utilizado' using errcode = '22023';
  end if;
  if exists (select 1 from public.caja_turnos where operador_id = v_operador and cerrada is null) then
    raise exception 'Ya tienes un turno abierto' using errcode = '22023';
  end if;
  insert into public.caja_turnos (id, operador_id, apertura) values (p_id, v_operador, p_apertura);
  return p_id;
end $$;

create function public.registrar_movimiento_caja(
  p_id uuid, p_turno uuid, p_tipo text, p_importe numeric, p_concepto text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_turno public.caja_turnos;
  v_movimiento public.caja_movimientos;
  v_concepto text := btrim(coalesce(p_concepto, ''));
  v_esperado numeric;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or coalesce(p_tipo, '') not in ('ingreso','retiro')
    or p_importe is null or p_importe not between 0.01 and 9999999999.99 or scale(p_importe) > 2
    or length(v_concepto) not between 3 and 200 then
    raise exception 'Movimiento de efectivo inválido' using errcode = '22023';
  end if;

  perform privado.bloquear_caja(auth.uid());
  select * into v_turno from public.caja_turnos where id = p_turno and operador_id = auth.uid();
  if not found then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_movimiento from public.caja_movimientos where id = p_id;
  if found then
    if v_movimiento.turno_id = p_turno and v_movimiento.tipo = p_tipo
      and v_movimiento.importe = p_importe and v_movimiento.concepto = v_concepto then
      return p_id;
    end if;
    raise exception 'Identificador de movimiento ya utilizado' using errcode = '22023';
  end if;
  if v_turno.cerrada is not null then
    raise exception 'El turno ya está cerrado' using errcode = '22023';
  end if;
  if p_tipo = 'retiro' then
    select efectivo_esperado into strict v_esperado from public.resumen_turnos_caja where id = p_turno;
    if p_importe > v_esperado then
      raise exception 'El retiro excede el efectivo esperado' using errcode = '22023';
    end if;
  end if;
  insert into public.caja_movimientos (id, turno_id, tipo, importe, concepto, registrado_por)
  values (p_id, p_turno, p_tipo, p_importe, v_concepto, auth.uid());
  return p_id;
end $$;

create function public.cerrar_turno_caja(p_turno uuid, p_efectivo_contado numeric) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := coalesce(privado.rol_sistema(), '');
  v_operador uuid;
  v_turno public.caja_turnos;
  v_esperado numeric;
begin
  if v_rol not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_efectivo_contado is null or p_efectivo_contado not between 0 and 9999999999.99 or scale(p_efectivo_contado) > 2 then
    raise exception 'Efectivo contado inválido' using errcode = '22023';
  end if;

  select operador_id into v_operador from public.caja_turnos
  where id = p_turno and (v_rol = 'admin' or operador_id = auth.uid());
  if not found then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  perform privado.bloquear_caja(v_operador);
  select * into strict v_turno from public.caja_turnos where id = p_turno;
  if v_turno.cerrada is not null then
    if v_turno.efectivo_contado = p_efectivo_contado then return p_turno; end if;
    raise exception 'El turno ya está cerrado' using errcode = '22023';
  end if;

  select efectivo_esperado into strict v_esperado from public.resumen_turnos_caja where id = p_turno;
  update public.caja_turnos
  set cerrada = clock_timestamp(), cerrada_por = auth.uid(),
    efectivo_esperado_cierre = v_esperado, efectivo_contado = p_efectivo_contado
  where id = p_turno;
  return p_turno;
end $$;

revoke all on function public.abrir_turno_caja(uuid,numeric), public.registrar_movimiento_caja(uuid,uuid,text,numeric,text),
  public.cerrar_turno_caja(uuid,numeric) from public, anon, authenticated, service_role;
grant execute on function public.abrir_turno_caja(uuid,numeric), public.registrar_movimiento_caja(uuid,uuid,text,numeric,text),
  public.cerrar_turno_caja(uuid,numeric) to authenticated;

-- ---------------------------------------------------------------------
-- 20261203000800_ventas_mostrador.sql
-- ---------------------------------------------------------------------

alter table public.ventas_taller
  alter column cotizacion_id drop not null,
  alter column visita_id drop not null,
  alter column placa drop not null,
  add column cliente_mostrador_id uuid references public.clientes(id),
  add column solicitud_mostrador jsonb,
  add column anulada timestamptz,
  add column anulada_por uuid references public.perfiles(id),
  add column motivo_anulacion text,
  add constraint ventas_taller_origen check (
    (visita_id is not null and cotizacion_id is not null and placa is not null
      and solicitud_mostrador is null and cliente_mostrador_id is null and anulada is null)
    or (visita_id is null and cotizacion_id is null and placa is null and solicitud_mostrador is not null)
  ),
  add constraint ventas_taller_anulacion check (
    (anulada is null and anulada_por is null and motivo_anulacion is null)
    or (anulada is not null and anulada_por is not null and motivo_anulacion is not null
      and length(btrim(motivo_anulacion)) between 3 and 240)
  );

alter table public.ventas_taller_items
  add column producto_id text references public.productos(legacy_id),
  add column almacen text,
  add column precio_con_igv numeric(12,2),
  add constraint ventas_taller_items_mostrador check (
    (producto_id is null and almacen is null and precio_con_igv is null)
    or (tipo = 'repuesto' and producto_id is not null and almacen is not null
      and precio_con_igv is not null and precio_con_igv > 0)
  ),
  drop column subtotal;

alter table public.ventas_taller_items add column subtotal numeric(12,2)
  generated always as (
    case when precio_con_igv is null then round(cantidad * precio_unitario, 2)
      else round(round(cantidad * precio_con_igv, 2) / 1.18, 2) end
  ) stored;

create trigger auditoria_ventas_taller_anular after update of anulada on public.ventas_taller
  for each row execute function privado.registrar_auditoria();

create or replace view public.resumen_ventas_taller with (security_invoker = true) as
select v.id, v.numero, v.cotizacion_id, v.visita_id, v.cliente, v.documento, v.placa,
  v.subtotal, v.igv, v.total, v.registrada, v.registrada_por,
  c.cobrado, case when v.anulada is null then v.total - c.cobrado else 0 end as saldo,
  v.anulada, v.motivo_anulacion
from public.ventas_taller v
cross join lateral (
  select coalesce(sum(importe), 0) as cobrado
  from public.ventas_taller_cobros where venta_id = v.id
) c;

create function public.buscar_productos_mostrador(p_termino text)
returns table(producto_id text, nombre text, unidad text, almacen text, existencia numeric, precio numeric)
language sql stable security definer set search_path = '' as $$
  select s.producto_id, s.nombre, s.unidad, s.almacen, s.existencia, s.precio
  from privado.buscar_stock_erp(p_termino, true) s
  where (select privado.rol_sistema()) in ('admin','vendedor');
$$;

create function public.crear_venta_mostrador(p_id uuid, p_cliente uuid, p_items jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_venta public.ventas_taller;
  v_cliente public.clientes;
  v_item jsonb;
  v_producto public.productos;
  v_lineas jsonb := '[]'::jsonb;
  v_precio numeric;
  v_cantidad numeric;
  v_total_linea numeric;
  v_subtotal numeric := 0;
  v_total numeric := 0;
  v_posicion int := 0;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Venta inválida' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) not between 1 and 20 then
    raise exception 'Registra entre 1 y 20 líneas' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('venta-mostrador:' || p_id::text, 0));
  select * into v_venta from public.ventas_taller where id = p_id;
  if found then
    if v_venta.registrada_por = auth.uid() and v_venta.cliente_mostrador_id is not distinct from p_cliente
      and v_venta.solicitud_mostrador = p_items then return v_venta.id; end if;
    raise exception 'El identificador ya corresponde a otra venta' using errcode = '22023';
  end if;

  if p_cliente is not null then
    select * into v_cliente from public.clientes where id = p_cliente and activo;
    if not found then raise exception 'Cliente no disponible' using errcode = '22023'; end if;
  end if;

  for v_item in select value from jsonb_array_elements(p_items)
    order by (value->>'producto') collate "C", (value->>'almacen') collate "C" loop
    if coalesce(length(v_item->>'producto'), 0) not between 1 and 150
      or coalesce(length(v_item->>'almacen'), 0) not between 1 and 150
      or coalesce(v_item->>'cantidad', '') !~ '^[0-9]{1,3}(\.[0-9]{1,3})?$'
      or coalesce(v_item->>'precio', '') !~ '^[0-9]{1,6}(\.[0-9]{1,2})?$' then
      raise exception 'Producto, almacén o cantidad inválidos' using errcode = '22023';
    end if;
    v_cantidad := (v_item->>'cantidad')::numeric;
    if v_cantidad <= 0 then raise exception 'Cantidad inválida' using errcode = '22023'; end if;
    perform privado.mover_stock_erp(v_item->>'producto', v_item->>'almacen', -v_cantidad, 'venta', p_id);
    select * into v_producto from public.productos
    where legacy_id = v_item->>'producto' and activo and tipo = 'almacenable';
    v_precio := round(v_producto.precio_minorista, 2);
    if v_precio is null or v_precio not between 0.01 and 999999.99
      or v_precio <> (v_item->>'precio')::numeric then
      raise exception 'El producto no está disponible con el precio mostrado' using errcode = '22023';
    end if;
    v_total_linea := round(v_cantidad * v_precio, 2);
    if v_total_linea <= 0 then raise exception 'La línea debe tener un importe positivo' using errcode = '22023'; end if;
    v_total := v_total + v_total_linea;
    v_subtotal := v_subtotal + round(v_total_linea / 1.18, 2);
    v_lineas := v_lineas || jsonb_build_array(jsonb_build_object(
      'producto', v_producto.legacy_id, 'almacen', v_item->>'almacen',
      'nombre', left(btrim(v_producto.nombre), 1000), 'cantidad', v_cantidad, 'precio', v_precio
    ));
  end loop;

  if v_total > 9999999999.99 then raise exception 'Importe total fuera de rango' using errcode = '22023'; end if;
  insert into public.ventas_taller (id, cliente, documento, subtotal, igv, registrada_por, cliente_mostrador_id, solicitud_mostrador)
  values (p_id, coalesce(v_cliente.nombre, 'Cliente de mostrador'), v_cliente.documento,
    v_subtotal, v_total - v_subtotal, auth.uid(), p_cliente, p_items);
  for v_item in select value from jsonb_array_elements(v_lineas) loop
    v_posicion := v_posicion + 1;
    v_cantidad := (v_item->>'cantidad')::numeric;
    v_precio := (v_item->>'precio')::numeric;
    insert into public.ventas_taller_items (
      venta_id, orden, tipo, descripcion, cantidad, precio_unitario, producto_id, almacen, precio_con_igv
    ) values (
      p_id, v_posicion, 'repuesto', v_item->>'nombre', v_cantidad, round(v_precio / 1.18, 2),
      v_item->>'producto', v_item->>'almacen', v_precio
    );
  end loop;
  return p_id;
end $$;

create function public.anular_venta_mostrador(p_venta uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_venta public.ventas_taller;
  v_linea public.ventas_taller_items;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(length(btrim(p_motivo)), 0) not between 3 and 240 then
    raise exception 'Motivo de anulación inválido' using errcode = '22023';
  end if;
  select * into strict v_venta from public.ventas_taller where id = p_venta for update;
  if v_venta.solicitud_mostrador is null then
    raise exception 'La venta debe ser de mostrador' using errcode = '22023';
  end if;
  if v_venta.anulada is not null then return; end if;
  if exists(select 1 from public.ventas_taller_cobros where venta_id = p_venta) then
    raise exception 'La venta tiene cobros registrados' using errcode = '22023';
  end if;
  for v_linea in select * from public.ventas_taller_items where venta_id = p_venta
    order by producto_id collate "C", almacen collate "C" loop
    perform privado.mover_stock_erp(v_linea.producto_id, v_linea.almacen, v_linea.cantidad, 'devolucion', p_venta);
  end loop;
  update public.ventas_taller set anulada = now(), anulada_por = auth.uid(), motivo_anulacion = btrim(p_motivo)
  where id = p_venta;
end $$;

create function privado.impedir_cobro_venta_anulada() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists(select 1 from public.ventas_taller where id = new.venta_id and anulada is not null) then
    raise exception 'La venta está anulada' using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function privado.impedir_cobro_venta_anulada() from public, anon, authenticated, service_role;
create trigger impedir_cobro_venta_anulada before insert on public.ventas_taller_cobros
  for each row execute function privado.impedir_cobro_venta_anulada();

create or replace function public.indicadores_ventas_taller() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_mes timestamp := date_trunc('month', now() at time zone 'America/Lima');
  v_desde timestamptz := v_mes at time zone 'America/Lima';
  v_hasta timestamptz := (v_mes + interval '1 month') at time zone 'America/Lima';
  v_anterior timestamptz := (v_mes - interval '1 month') at time zone 'America/Lima';
  v_anio timestamptz := date_trunc('year', v_mes) at time zone 'America/Lima';
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','vendedor','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return (select jsonb_build_object(
    'ventas_mes', coalesce(sum(v.total) filter (where v.registrada >= v_desde and v.registrada < v_hasta), 0)
      - coalesce(sum(v.total) filter (where v.anulada >= v_desde and v.anulada < v_hasta), 0),
    'ventas_mes_anterior', coalesce(sum(v.total) filter (where v.registrada >= v_anterior and v.registrada < v_desde), 0)
      - coalesce(sum(v.total) filter (where v.anulada >= v_anterior and v.anulada < v_desde), 0),
    'ventas_anio', coalesce(sum(v.total) filter (where v.registrada >= v_anio and v.registrada < v_hasta), 0)
      - coalesce(sum(v.total) filter (where v.anulada >= v_anio and v.anulada < v_hasta), 0),
    'cobros_mes', (select coalesce(sum(importe), 0) from public.ventas_taller_cobros where registrado >= v_desde and registrado < v_hasta),
    'saldo_pendiente', coalesce(sum(v.total) filter (where v.anulada is null), 0)
      - (select coalesce(sum(importe), 0) from public.ventas_taller_cobros)
  ) from public.ventas_taller v);
end $$;

revoke all on function public.buscar_productos_mostrador(text), public.crear_venta_mostrador(uuid,uuid,jsonb),
  public.anular_venta_mostrador(uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.buscar_productos_mostrador(text), public.crear_venta_mostrador(uuid,uuid,jsonb),
  public.anular_venta_mostrador(uuid,text) to authenticated;

-- ---------------------------------------------------------------------
-- 20261203001000_caja_pagos_proveedor.sql
-- ---------------------------------------------------------------------

alter table public.pagos_proveedor_erp
  add column movimiento_caja_id uuid unique references public.caja_movimientos(id);

create function privado.aplicar_pago_proveedor_caja() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_turno uuid;
  v_orden bigint;
begin
  if new.medio <> 'efectivo' then return new; end if;

  perform privado.bloquear_caja(new.registrado_por);
  select id into v_turno from public.caja_turnos
  where operador_id = new.registrado_por and cerrada is null;
  if not found then return new; end if;

  select numero into strict v_orden from public.compras_erp where id = new.compra_id;
  new.movimiento_caja_id := public.registrar_movimiento_caja(
    gen_random_uuid(), v_turno, 'retiro', new.importe, 'Pago a proveedor OC-' || v_orden
  );
  return new;
end $$;

revoke all on function privado.aplicar_pago_proveedor_caja() from public, anon, authenticated, service_role;
create trigger aplicar_pago_proveedor_caja before insert on public.pagos_proveedor_erp
  for each row execute function privado.aplicar_pago_proveedor_caja();

-- ---------------------------------------------------------------------
-- 20261203001100_devoluciones_mostrador.sql
-- ---------------------------------------------------------------------

create table public.devoluciones_mostrador (
  id uuid primary key default gen_random_uuid(),
  venta_id uuid not null unique references public.ventas_taller(id),
  motivo text not null check (length(btrim(motivo)) between 3 and 240),
  importe numeric(12,2) not null check (importe > 0),
  movimiento_caja_id uuid unique references public.caja_movimientos(id),
  registrada timestamptz not null,
  registrada_por uuid not null references public.perfiles(id)
);

create table public.devoluciones_mostrador_cobros (
  id uuid primary key default gen_random_uuid(),
  devolucion_id uuid not null references public.devoluciones_mostrador(id),
  cobro_id uuid not null unique references public.ventas_taller_cobros(id),
  medio text not null check (medio in ('efectivo','tarjeta','transferencia','billetera')),
  importe numeric(12,2) not null check (importe > 0),
  referencia text check (
    (medio = 'efectivo' and referencia is null)
    or (medio <> 'efectivo' and referencia is not null and length(btrim(referencia)) between 1 and 100)
  )
);

create index devoluciones_mostrador_fecha on public.devoluciones_mostrador (registrada);
create index devoluciones_mostrador_cobros_devolucion on public.devoluciones_mostrador_cobros (devolucion_id);

do $$
declare tabla text;
begin
  foreach tabla in array array['devoluciones_mostrador','devoluciones_mostrador_cobros'] loop
    execute format('alter table public.%I enable row level security', tabla);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', tabla);
    execute format('grant select on public.%I to authenticated', tabla);
    execute format('create policy lectura_devoluciones_mostrador on public.%I for select to authenticated using ((select privado.rol_sistema()) in (''admin'',''vendedor'',''caja''))', tabla);
    execute format('create trigger auditoria_devoluciones_mostrador after insert on public.%I for each row execute function privado.registrar_auditoria()', tabla);
  end loop;
end $$;

create function public.devolver_venta_mostrador(p_venta uuid, p_motivo text, p_referencias jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_venta public.ventas_taller;
  v_devolucion public.devoluciones_mostrador;
  v_detalle public.ventas_taller_items;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_fecha timestamptz;
  v_total numeric;
  v_efectivo numeric;
  v_cobros bigint;
  v_turno uuid;
  v_movimiento uuid;
  v_referencias jsonb;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 or jsonb_typeof(p_referencias) is distinct from 'object' then
    raise exception 'Motivo o referencias de devolución inválidos' using errcode = '22023';
  end if;

  select * into strict v_venta from public.ventas_taller where id = p_venta for update;
  if v_venta.solicitud_mostrador is null then
    raise exception 'La venta debe ser de mostrador' using errcode = '22023';
  end if;

  select count(*), coalesce(sum(importe), 0), coalesce(sum(importe) filter (where medio = 'efectivo'), 0)
  into v_cobros, v_total, v_efectivo
  from public.ventas_taller_cobros where venta_id = p_venta;
  if v_cobros = 0 then
    raise exception 'La venta no tiene cobros para devolver' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_object_keys(p_referencias)) <> v_cobros or exists (
    select 1 from public.ventas_taller_cobros c where c.venta_id = p_venta and (
      not (p_referencias ? c.id::text)
      or (c.medio = 'efectivo' and (p_referencias -> c.id::text) is distinct from 'null'::jsonb)
      or (c.medio <> 'efectivo' and (
        jsonb_typeof(p_referencias -> c.id::text) is distinct from 'string'
        or length(btrim(p_referencias ->> c.id::text)) not between 1 and 100
      ))
    )
  ) then
    raise exception 'Revisa los cobros y sus referencias de devolución' using errcode = '22023';
  end if;

  select * into v_devolucion from public.devoluciones_mostrador where venta_id = p_venta;
  if found then
    select jsonb_object_agg(d.cobro_id::text, d.referencia) into v_referencias
    from public.devoluciones_mostrador_cobros d where d.devolucion_id = v_devolucion.id;
    if v_devolucion.registrada_por = auth.uid() and v_devolucion.motivo = v_motivo and v_referencias = (
      select jsonb_object_agg(clave, btrim(valor)) from jsonb_each_text(p_referencias) t(clave, valor)
    ) then
      return v_devolucion.id;
    end if;
    raise exception 'La venta ya tiene una devolución registrada' using errcode = '22023';
  end if;
  if v_venta.anulada is not null then
    raise exception 'La venta está anulada' using errcode = '22023';
  end if;

  if v_efectivo > 0 then
    perform privado.bloquear_caja(auth.uid());
    select id into v_turno from public.caja_turnos where operador_id = auth.uid() and cerrada is null;
    if not found then
      raise exception 'Abre un turno de caja para devolver efectivo' using errcode = '22023';
    end if;
    v_movimiento := public.registrar_movimiento_caja(
      gen_random_uuid(), v_turno, 'retiro', v_efectivo, 'Devolución NV-' || v_venta.numero
    );
  end if;

  v_fecha := clock_timestamp();
  insert into public.devoluciones_mostrador (venta_id, motivo, importe, movimiento_caja_id, registrada, registrada_por)
  values (p_venta, v_motivo, v_total, v_movimiento, v_fecha, auth.uid()) returning * into v_devolucion;
  insert into public.devoluciones_mostrador_cobros (devolucion_id, cobro_id, medio, importe, referencia)
  select v_devolucion.id, c.id, c.medio, c.importe, btrim(p_referencias ->> c.id::text)
  from public.ventas_taller_cobros c where c.venta_id = p_venta;

  for v_detalle in select * from public.ventas_taller_items where venta_id = p_venta
    order by producto_id collate "C", almacen collate "C", orden loop
    perform privado.mover_stock_erp(v_detalle.producto_id, v_detalle.almacen, v_detalle.cantidad, 'devolucion', p_venta);
  end loop;
  update public.ventas_taller set anulada = v_fecha, anulada_por = auth.uid(), motivo_anulacion = v_motivo
  where id = p_venta;
  return v_devolucion.id;
end $$;

revoke all on function public.devolver_venta_mostrador(uuid,text,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.devolver_venta_mostrador(uuid,text,jsonb) to authenticated;

create or replace view public.resumen_ventas_taller with (security_invoker = true) as
select v.id, v.numero, v.cotizacion_id, v.visita_id, v.cliente, v.documento, v.placa,
  v.subtotal, v.igv, v.total, v.registrada, v.registrada_por,
  c.cobrado - coalesce(d.importe, 0) as cobrado,
  case when v.anulada is null then v.total - c.cobrado else 0 end as saldo,
  v.anulada, v.motivo_anulacion, c.cobrado as cobrado_bruto,
  coalesce(d.importe, 0) as devuelto, d.id as devolucion_id
from public.ventas_taller v
cross join lateral (
  select coalesce(sum(importe), 0) as cobrado from public.ventas_taller_cobros where venta_id = v.id
) c
left join public.devoluciones_mostrador d on d.venta_id = v.id;

create or replace function public.indicadores_ventas_taller() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_mes timestamp := date_trunc('month', now() at time zone 'America/Lima');
  v_desde timestamptz := v_mes at time zone 'America/Lima';
  v_hasta timestamptz := (v_mes + interval '1 month') at time zone 'America/Lima';
  v_anterior timestamptz := (v_mes - interval '1 month') at time zone 'America/Lima';
  v_anio timestamptz := date_trunc('year', v_mes) at time zone 'America/Lima';
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','vendedor','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return (select jsonb_build_object(
    'ventas_mes', coalesce(sum(v.total) filter (where v.registrada >= v_desde and v.registrada < v_hasta), 0)
      - coalesce(sum(v.total) filter (where v.anulada >= v_desde and v.anulada < v_hasta), 0),
    'ventas_mes_anterior', coalesce(sum(v.total) filter (where v.registrada >= v_anterior and v.registrada < v_desde), 0)
      - coalesce(sum(v.total) filter (where v.anulada >= v_anterior and v.anulada < v_desde), 0),
    'ventas_anio', coalesce(sum(v.total) filter (where v.registrada >= v_anio and v.registrada < v_hasta), 0)
      - coalesce(sum(v.total) filter (where v.anulada >= v_anio and v.anulada < v_hasta), 0),
    'cobros_mes', (select coalesce(sum(importe), 0) from public.ventas_taller_cobros where registrado >= v_desde and registrado < v_hasta)
      - (select coalesce(sum(importe), 0) from public.devoluciones_mostrador where registrada >= v_desde and registrada < v_hasta),
    'saldo_pendiente', coalesce(sum(v.total) filter (where v.anulada is null), 0)
      - (select coalesce(sum(c.importe), 0) from public.ventas_taller_cobros c
        join public.ventas_taller s on s.id = c.venta_id where s.anulada is null)
  ) from public.ventas_taller v);
end $$;

-- ---------------------------------------------------------------------
-- 20261203001200_repuestos_taller.sql
-- ---------------------------------------------------------------------

alter table public.ventas_taller_items
  drop constraint ventas_taller_items_mostrador,
  add constraint ventas_taller_items_origen_repuesto check (
    (producto_id is null and almacen is null and precio_con_igv is null)
    or (tipo = 'repuesto' and producto_id is not null and almacen is not null
      and (precio_con_igv is null or precio_con_igv > 0))
  );

create or replace function public.crear_venta_taller(p_visita uuid, p_items jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_visita public.visitas;
  v_cotizacion public.cotizaciones;
  v_venta uuid;
  v_item jsonb;
  v_posicion bigint;
  v_subtotal numeric;
  v_producto text;
  v_almacen text;
  v_salida record;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;

  select * into strict v_visita from public.visitas where id = p_visita for update;
  select id into v_venta from public.ventas_taller where visita_id = p_visita;
  if found then return v_venta; end if;

  if v_visita.estado not in ('aprobado','en_proceso','listo','entregado') then
    raise exception 'La cotización requiere aprobación' using errcode = '22023';
  end if;
  select * into strict v_cotizacion from public.cotizaciones where visita_id = p_visita for share;
  if v_cotizacion.subtotal <= 0 then
    raise exception 'La cotización requiere un importe positivo' using errcode = '22023';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Detalle de venta inválido' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) not between 1 and 20 then
    raise exception 'Registra entre 1 y 20 líneas' using errcode = '22023';
  end if;

  insert into public.ventas_taller (cotizacion_id, visita_id, cliente, documento, placa, subtotal, igv, registrada_por)
  select v_cotizacion.id, p_visita, c.nombre, c.documento, v.placa, v_cotizacion.subtotal, v_cotizacion.igv, auth.uid()
  from public.vehiculos v join public.clientes c on c.id = v.cliente_id
  where v.id = v_visita.vehiculo_id and c.id = v_visita.cliente_id
  returning id into strict v_venta;

  for v_item, v_posicion in select value, ordinality from jsonb_array_elements(p_items) with ordinality loop
    if coalesce(v_item->>'tipo', '') not in ('servicio','repuesto')
      or coalesce(length(btrim(v_item->>'descripcion')), 0) not between 2 and 1000
      or coalesce(v_item->>'cantidad', '') !~ '^[0-9]{1,5}(\.[0-9]{1,3})?$'
      or coalesce(v_item->>'precio', '') !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$' then
      raise exception 'Detalle de venta inválido' using errcode = '22023';
    end if;
    if (v_item->>'cantidad')::numeric <= 0 then
      raise exception 'Cantidad de venta inválida' using errcode = '22023';
    end if;

    v_producto := nullif(v_item->>'producto_id', '');
    v_almacen := nullif(v_item->>'almacen', '');
    if (v_producto is null) <> (v_almacen is null)
      or coalesce(jsonb_typeof(v_item->'producto_id'), 'null') not in ('string','null')
      or coalesce(jsonb_typeof(v_item->'almacen'), 'null') not in ('string','null')
      or (v_producto is not null and (v_item->>'tipo' <> 'repuesto'
        or length(v_producto) > 150 or length(v_almacen) > 150)) then
      raise exception 'El repuesto requiere producto y almacén válidos' using errcode = '22023';
    end if;
    if v_producto is not null and not exists (
      select 1 from public.productos where legacy_id = v_producto
    ) then
      raise exception 'Repuesto almacenable no disponible' using errcode = '22023';
    end if;

    insert into public.ventas_taller_items (venta_id, orden, tipo, descripcion, cantidad, precio_unitario, producto_id, almacen)
    values (v_venta, v_posicion::int, v_item->>'tipo', btrim(v_item->>'descripcion'),
      (v_item->>'cantidad')::numeric, (v_item->>'precio')::numeric, v_producto, v_almacen);
  end loop;

  select sum(subtotal) into v_subtotal from public.ventas_taller_items where venta_id = v_venta;
  if v_subtotal <> v_cotizacion.subtotal then
    raise exception 'El detalle debe sumar el subtotal aprobado' using errcode = '22023';
  end if;

  for v_salida in
    select producto_id, almacen, sum(cantidad) as cantidad
    from public.ventas_taller_items where venta_id = v_venta and producto_id is not null
    group by producto_id, almacen
    order by producto_id collate "C", almacen collate "C"
  loop
    perform privado.mover_stock_erp(v_salida.producto_id, v_salida.almacen, -v_salida.cantidad, 'venta', v_venta);
  end loop;

  return v_venta;
end $$;

-- ---------------------------------------------------------------------
-- 20261203001300_diagnostico_erp.sql
-- ---------------------------------------------------------------------

create function public.diagnostico_erp() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'clientes', to_regclass('public.clientes') is not null and exists (
      select 1 from pg_catalog.pg_attribute where attrelid = to_regclass('public.clientes')
        and attname = 'documento_normalizado' and not attisdropped
    ),
    'taller', to_regprocedure('public.ingresar_visita(jsonb)') is not null
      and to_regprocedure('public.avanzar_visita(jsonb)') is not null,
    'mantenimiento', to_regprocedure('public.programar_mantenimiento_vehiculo(uuid,uuid,text,integer,date)') is not null,
    'ventas', to_regclass('public.resumen_ventas_taller') is not null
      and to_regprocedure('public.crear_venta_taller(uuid,jsonb)') is not null
      and to_regprocedure('public.registrar_cobro_taller(uuid,uuid,numeric,text,text)') is not null,
    'inventario', to_regclass('public.movimientos_stock_erp') is not null
      and to_regprocedure('public.kardex_stock_erp(text,text,integer)') is not null,
    'repuestos_taller', exists (
      select 1 from pg_catalog.pg_constraint
      where conrelid = to_regclass('public.ventas_taller_items')
        and conname = 'ventas_taller_items_origen_repuesto'
    ),
    'mostrador', to_regprocedure('public.crear_venta_mostrador(uuid,uuid,jsonb)') is not null,
    'devoluciones', to_regprocedure('public.devolver_venta_mostrador(uuid,text,jsonb)') is not null,
    'compras', to_regprocedure('public.recibir_compra_erp(uuid,text,date)') is not null
      and to_regprocedure('public.pagar_compra_erp(uuid,uuid,numeric,text,text)') is not null,
    'caja', to_regclass('public.resumen_turnos_caja') is not null
      and to_regprocedure('public.cerrar_turno_caja(uuid,numeric)') is not null
      and exists (
        select 1 from pg_catalog.pg_attribute where attrelid = to_regclass('public.pagos_proveedor_erp')
          and attname = 'movimiento_caja_id' and not attisdropped
      ),
    'reportes', to_regclass('public.resultados_mensuales') is not null
      and to_regprocedure('public.indicadores_ventas_taller()') is not null,
    'documentos_internos', to_regclass('public.documentos_servicio') is not null
      and to_regprocedure('public.registrar_documento_servicio(uuid,uuid,text,text,text,text,numeric,numeric)') is not null
  );
end $$;

revoke all on function public.diagnostico_erp() from public, anon, authenticated, service_role;
grant execute on function public.diagnostico_erp() to authenticated;

-- ---------------------------------------------------------------------
-- 20261203001400_cpe_ventas.sql
-- ---------------------------------------------------------------------

create table public.series_cpe_erp (
  ambiente text not null check (ambiente in ('pruebas','produccion')),
  serie text not null check (serie ~ '^[BF][A-Z0-9]{3}$'),
  siguiente integer not null check (siguiente between 1 and 100000000),
  primary key (ambiente, serie)
);

create table public.cpe_ventas_erp (
  id uuid primary key default gen_random_uuid(),
  venta_id uuid not null unique references public.ventas_taller(id),
  ambiente text not null,
  tipo text not null check (tipo in ('boleta','factura')),
  serie text not null,
  numero integer not null check (numero between 1 and 99999999),
  estado text not null default 'preparado' check (estado in ('preparado','enviando','pendiente','incierto','aceptado','rechazado')),
  receptor text not null check (length(receptor) between 2 and 120),
  documento text not null check ((tipo = 'factura' and documento ~ '^[0-9]{11}$') or (tipo = 'boleta' and documento ~ '^[0-9]{8}$')),
  direccion text not null check (length(direccion) <= 200 and (tipo <> 'factura' or length(direccion) >= 3)),
  fecha_emision date not null,
  actualizada timestamptz not null default now(),
  creado_por uuid not null references public.perfiles(id),
  codigo text,
  pdf text,
  xml text,
  cdr text,
  foreign key (ambiente, serie) references public.series_cpe_erp(ambiente, serie),
  unique (ambiente, serie, numero),
  check ((tipo = 'factura' and serie like 'F%') or (tipo = 'boleta' and serie like 'B%'))
);

alter table public.series_cpe_erp enable row level security;
alter table public.cpe_ventas_erp enable row level security;
revoke all on public.series_cpe_erp, public.cpe_ventas_erp from public, anon, authenticated, service_role;
grant select on public.cpe_ventas_erp to authenticated;
create policy leer_cpe_ventas on public.cpe_ventas_erp for select to authenticated
  using ((select privado.rol_sistema()) in ('admin','caja'));
create trigger auditoria_cpe_ventas after insert or update on public.cpe_ventas_erp
  for each row execute function privado.registrar_auditoria();

create function public.preparar_cpe_venta(
  p_venta uuid, p_ambiente text, p_tipo text, p_serie text, p_primer_numero integer,
  p_receptor text, p_documento text, p_direccion text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_venta public.ventas_taller;
  v_existente public.cpe_ventas_erp;
  v_numero int;
  v_id uuid;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into strict v_venta from public.ventas_taller where id = p_venta for update;
  if v_venta.anulada is not null or coalesce((
    select sum(importe) from public.ventas_taller_cobros where venta_id = p_venta
  ), 0) <> v_venta.total then
    raise exception 'La venta debe estar vigente y pagada por completo' using errcode = '22023';
  end if;
  select * into v_existente from public.cpe_ventas_erp where venta_id = p_venta;
  if found then
    if v_existente.ambiente = p_ambiente and v_existente.tipo = p_tipo and v_existente.serie = p_serie
      and v_existente.receptor = btrim(p_receptor) and v_existente.documento = btrim(p_documento)
      and v_existente.direccion = btrim(p_direccion) then return v_existente.id; end if;
    raise exception 'Ya existe un comprobante reservado para esta venta' using errcode = '22023';
  end if;
  insert into public.series_cpe_erp (ambiente, serie, siguiente)
  values (p_ambiente, p_serie, p_primer_numero) on conflict do nothing;
  update public.series_cpe_erp set siguiente = siguiente + 1
  where ambiente = p_ambiente and serie = p_serie and siguiente <= 99999999
  returning siguiente - 1 into strict v_numero;
  insert into public.cpe_ventas_erp
    (venta_id, ambiente, tipo, serie, numero, receptor, documento, direccion, fecha_emision, creado_por)
  values
    (p_venta, p_ambiente, p_tipo, p_serie, v_numero, btrim(p_receptor), btrim(p_documento),
     btrim(p_direccion), (now() at time zone 'America/Lima')::date, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

create function public.iniciar_envio_cpe(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  update public.cpe_ventas_erp set estado = 'enviando', actualizada = now()
  where id = p_id and estado = 'preparado' and fecha_emision = (now() at time zone 'America/Lima')::date;
  return found;
end $$;

create function public.registrar_estado_cpe(
  p_id uuid, p_estado text, p_codigo text, p_pdf text, p_xml text, p_cdr text
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(p_estado, '') not in ('pendiente','incierto','aceptado','rechazado')
    or (p_estado = 'aceptado' and p_codigo is distinct from '0') then
    raise exception 'Estado fiscal inválido' using errcode = '22023';
  end if;
  update public.cpe_ventas_erp set estado = p_estado, codigo = left(p_codigo, 24),
    pdf = case when p_estado = 'aceptado' then left(p_pdf, 2048) end,
    xml = case when p_estado = 'aceptado' then left(p_xml, 2048) end,
    cdr = case when p_estado = 'aceptado' then left(p_cdr, 2048) end,
    actualizada = now()
  where id = p_id and estado in ('enviando','pendiente','incierto');
  return found;
end $$;

create function privado.proteger_venta_con_cpe() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.anulada is not null and old.anulada is null and exists (
    select 1 from public.cpe_ventas_erp where venta_id = old.id
  ) then
    raise exception 'La venta tiene un trámite fiscal y requiere conciliación antes de anularse' using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function privado.proteger_venta_con_cpe() from public, anon, authenticated, service_role;
create trigger proteger_venta_con_cpe before update of anulada on public.ventas_taller
  for each row execute function privado.proteger_venta_con_cpe();

revoke all on function public.preparar_cpe_venta(uuid,text,text,text,integer,text,text,text),
  public.iniciar_envio_cpe(uuid), public.registrar_estado_cpe(uuid,text,text,text,text,text)
  from public, anon, authenticated, service_role;
grant execute on function public.preparar_cpe_venta(uuid,text,text,text,integer,text,text,text), public.iniciar_envio_cpe(uuid) to authenticated;
grant execute on function public.registrar_estado_cpe(uuid,text,text,text,text,text) to service_role;

-- ---------------------------------------------------------------------
-- 20261203001500_maestros_productos.sql
-- ---------------------------------------------------------------------

-- Alta y edición de productos y servicios desde el sistema.
-- Igual que en el ERP anterior, los servicios viven en public.productos con tipo = 'servicio'
-- para que ventas, cotizaciones y reportes sigan siendo mixtos.

alter table public.productos
  add column sku text check (sku is null or sku ~ '^[A-Z0-9._-]{1,40}$'),
  add column codigo_barras text check (codigo_barras is null or codigo_barras ~ '^[0-9A-Za-z-]{1,40}$'),
  add column creado_en timestamptz,
  add column actualizado_en timestamptz;

create unique index productos_sku_unico on public.productos (sku) where sku is not null;
create unique index productos_codigo_barras_unico on public.productos (codigo_barras) where codigo_barras is not null;

create function public.listar_productos_erp(p_tipo text, p_termino text, p_limite int, p_desde int)
returns table (
  id text, nombre text, categoria text, marca text, descripcion text, unidad text, tipo text,
  activo boolean, costo numeric, precio_minorista numeric, sku text, codigo_barras text, total bigint
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_rol text := privado.rol_sistema();
  v_termino text := nullif(btrim(p_termino), '');
begin
  if coalesce(v_rol, '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_tipo, '') not in ('almacenable', 'servicio') or length(v_termino) > 80
     or p_limite not between 1 and 100 or p_desde not between 0 and 1000000 then
    raise exception 'Consulta inválida' using errcode = '22023';
  end if;
  return query
    select p.legacy_id, p.nombre, p.categoria, p.marca, p.descripcion, p.unidad, p.tipo, p.activo,
      case when v_rol = 'admin' then p.costo end, p.precio_minorista, p.sku, p.codigo_barras,
      count(*) over ()
    from public.productos p
    where p.tipo = p_tipo
      and (v_termino is null
        or p.nombre ilike '%' || v_termino || '%'
        or p.marca ilike '%' || v_termino || '%'
        or p.categoria ilike '%' || v_termino || '%'
        or p.sku = upper(v_termino)
        or p.codigo_barras = v_termino)
    order by p.activo desc, p.nombre, p.legacy_id
    limit p_limite offset p_desde;
end $$;

create function public.guardar_producto_erp(
  p_id text, p_tipo text, p_nombre text, p_categoria text, p_marca text, p_descripcion text,
  p_unidad text, p_sku text, p_codigo_barras text, p_costo numeric, p_precio numeric, p_activo boolean
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_actual public.productos;
  v_nuevo public.productos;
  v_nombre text := btrim(p_nombre);
  v_categoria text := coalesce(nullif(btrim(p_categoria), ''), 'General');
  v_marca text := coalesce(btrim(p_marca), '');
  v_descripcion text := coalesce(btrim(p_descripcion), '');
  v_unidad text := upper(coalesce(nullif(btrim(p_unidad), ''), case when p_tipo = 'servicio' then 'SERV' else 'UND' end));
  v_sku text := nullif(upper(btrim(p_sku)), '');
  v_codigo text := nullif(btrim(p_codigo_barras), '');
  v_slug text;
  v_choque text;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or length(p_id) not between 1 and 250 or coalesce(p_tipo, '') not in ('almacenable', 'servicio')
     or p_activo is null
     or coalesce(length(v_nombre), 0) not between 2 and 120 or length(v_categoria) > 60
     or length(v_marca) > 60 or length(v_descripcion) > 500 or length(v_unidad) > 12
     or (v_sku is not null and v_sku !~ '^[A-Z0-9._-]{1,40}$')
     or (v_codigo is not null and v_codigo !~ '^[0-9A-Za-z-]{1,40}$')
     or (p_costo is not null and (p_costo < 0 or p_costo > 99999999.99 or scale(p_costo) > 2))
     or (p_precio is not null and (p_precio < 0 or p_precio > 99999999.99 or scale(p_precio) > 2)) then
    raise exception 'Datos del producto inválidos' using errcode = '22023';
  end if;

  select p.nombre into v_choque from public.productos p
    where p.legacy_id <> p_id and ((v_sku is not null and p.sku = v_sku)
      or (v_codigo is not null and p.codigo_barras = v_codigo))
    limit 1;
  if found then
    raise exception 'El SKU o código de barras ya pertenece a "%"', v_choque using errcode = '23505';
  end if;

  select * into v_actual from public.productos where legacy_id = p_id for update;
  if found then
    if v_actual.tipo <> p_tipo then
      raise exception 'No se puede cambiar el tipo de un artículo existente' using errcode = '22023';
    end if;
    update public.productos set nombre = v_nombre, categoria = v_categoria, marca = v_marca,
      descripcion = v_descripcion, unidad = v_unidad, sku = v_sku, codigo_barras = v_codigo,
      costo = p_costo, precio_minorista = p_precio, activo = p_activo, actualizado_en = now()
    where legacy_id = p_id returning * into v_nuevo;
    if to_jsonb(v_actual) - 'actualizado_en' is distinct from to_jsonb(v_nuevo) - 'actualizado_en' then
      insert into public.auditoria(actor_id, tabla, registro_id, operacion, antes, despues)
      values (auth.uid(), 'productos', md5(p_id)::uuid, 'UPDATE', to_jsonb(v_actual), to_jsonb(v_nuevo));
    end if;
    return p_id;
  end if;

  if p_id !~ '^prd-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Identificador de alta inválido' using errcode = '22023';
  end if;
  if p_tipo = 'almacenable' then
    v_slug := btrim(regexp_replace(lower(translate(v_nombre, 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunaeiouun')),
      '[^a-z0-9]+', '-', 'g'), '-');
    v_slug := left(coalesce(nullif(v_slug, ''), 'producto'), 80);
    v_slug := btrim(v_slug, '-') || '-' || substr(md5(p_id), 1, 6);
  end if;
  insert into public.productos(legacy_id, slug, nombre, categoria, marca, descripcion, unidad, tipo, activo,
    costo, precio_minorista, sku, codigo_barras, creado_en, actualizado_en)
  values (p_id, v_slug, v_nombre, v_categoria, v_marca, v_descripcion, v_unidad, p_tipo, p_activo,
    p_costo, p_precio, v_sku, v_codigo, now(), now())
  returning * into v_nuevo;
  insert into public.auditoria(actor_id, tabla, registro_id, operacion, antes, despues)
  values (auth.uid(), 'productos', md5(p_id)::uuid, 'INSERT', null, to_jsonb(v_nuevo));
  return p_id;
end $$;

revoke all on function public.listar_productos_erp(text, text, int, int),
  public.guardar_producto_erp(text, text, text, text, text, text, text, text, text, numeric, numeric, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.listar_productos_erp(text, text, int, int),
  public.guardar_producto_erp(text, text, text, text, text, text, text, text, text, numeric, numeric, boolean)
  to authenticated;

-- El diagnóstico informa si este módulo está aplicado.
create or replace function public.diagnostico_erp() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'clientes', to_regclass('public.clientes') is not null and exists (
      select 1 from pg_catalog.pg_attribute where attrelid = to_regclass('public.clientes')
        and attname = 'documento_normalizado' and not attisdropped
    ),
    'taller', to_regprocedure('public.ingresar_visita(jsonb)') is not null
      and to_regprocedure('public.avanzar_visita(jsonb)') is not null,
    'mantenimiento', to_regprocedure('public.programar_mantenimiento_vehiculo(uuid,uuid,text,integer,date)') is not null,
    'ventas', to_regclass('public.resumen_ventas_taller') is not null
      and to_regprocedure('public.crear_venta_taller(uuid,jsonb)') is not null
      and to_regprocedure('public.registrar_cobro_taller(uuid,uuid,numeric,text,text)') is not null,
    'inventario', to_regclass('public.movimientos_stock_erp') is not null
      and to_regprocedure('public.kardex_stock_erp(text,text,integer)') is not null,
    'repuestos_taller', exists (
      select 1 from pg_catalog.pg_constraint
      where conrelid = to_regclass('public.ventas_taller_items')
        and conname = 'ventas_taller_items_origen_repuesto'
    ),
    'mostrador', to_regprocedure('public.crear_venta_mostrador(uuid,uuid,jsonb)') is not null,
    'devoluciones', to_regprocedure('public.devolver_venta_mostrador(uuid,text,jsonb)') is not null,
    'compras', to_regprocedure('public.recibir_compra_erp(uuid,text,date)') is not null
      and to_regprocedure('public.pagar_compra_erp(uuid,uuid,numeric,text,text)') is not null,
    'caja', to_regclass('public.resumen_turnos_caja') is not null
      and to_regprocedure('public.cerrar_turno_caja(uuid,numeric)') is not null
      and exists (
        select 1 from pg_catalog.pg_attribute where attrelid = to_regclass('public.pagos_proveedor_erp')
          and attname = 'movimiento_caja_id' and not attisdropped
      ),
    'reportes', to_regclass('public.resultados_mensuales') is not null
      and to_regprocedure('public.indicadores_ventas_taller()') is not null,
    'documentos_internos', to_regclass('public.documentos_servicio') is not null
      and to_regprocedure('public.registrar_documento_servicio(uuid,uuid,text,text,text,text,numeric,numeric)') is not null,
    'catalogo', to_regprocedure('public.listar_productos_erp(text,text,integer,integer)') is not null
      and to_regprocedure('public.guardar_producto_erp(text,text,text,text,text,text,text,text,text,numeric,numeric,boolean)') is not null
  );
end $$;

-- ---------------------------------------------------------------------
-- 20261203001600_dashboard_erp.sql
-- ---------------------------------------------------------------------

-- Dashboard general del ERP con dos vistas sobre la misma base:
--   demo: todas las ventas vigentes (internas y fiscales).
--   ruc:  solo ventas con comprobante aceptado por SUNAT en ambiente de producción.

alter table public.empresa
  add column regimen_tributario text
    check (regimen_tributario in ('NRUS', 'RER', 'RMT', 'GENERAL'));

create function public.actualizar_regimen_tributario(p_regimen text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_regimen, '') not in ('NRUS', 'RER', 'RMT', 'GENERAL') then
    raise exception 'Régimen inválido' using errcode = '22023';
  end if;
  update public.empresa set regimen_tributario = p_regimen where legacy_id = 'config-empresa';
  if not found then
    raise exception 'Primero registra los datos de la empresa' using errcode = '22023';
  end if;
  insert into public.auditoria(actor_id, tabla, registro_id, operacion, antes, despues)
  values (auth.uid(), 'empresa', md5('config-empresa')::uuid, 'UPDATE', null,
    jsonb_build_object('regimen_tributario', p_regimen));
  return p_regimen;
end $$;

create function public.dashboard_erp(p_vista text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_ahora timestamp := now() at time zone 'America/Lima';
  v_hoy timestamptz := date_trunc('day', v_ahora) at time zone 'America/Lima';
  v_anio timestamptz := date_trunc('year', v_ahora) at time zone 'America/Lima';
  v_ruc boolean := p_vista = 'ruc';
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_vista, '') not in ('demo', 'ruc') then
    raise exception 'Vista inválida' using errcode = '22023';
  end if;

  return (
    with ventas as (
      select v.id, v.total, v.registrada,
        exists (
          select 1 from public.cpe_ventas_erp c
          where c.venta_id = v.id and c.ambiente = 'produccion' and c.estado = 'aceptado'
        ) as fiscal
      from public.ventas_taller v
      where v.anulada is null
    ),
    vigentes as (
      select * from ventas where not v_ruc or fiscal
    ),
    devoluciones as (
      -- Sin nota de crédito integrada, las devoluciones solo restan en la vista demo.
      select d.importe, d.registrada from public.devoluciones_mostrador d
      where not v_ruc
    ),
    compras as (
      select c.total, c.recibida_en from public.compras_erp c where c.recibida_en is not null
    ),
    meses as (
      select generate_series(date_trunc('month', v_ahora) - interval '11 months',
        date_trunc('month', v_ahora), interval '1 month') as mes
    ),
    serie as (
      select to_char(m.mes, 'YYYY-MM') as mes,
        coalesce((select sum(total) from vigentes
          where registrada >= m.mes at time zone 'America/Lima'
            and registrada < (m.mes + interval '1 month') at time zone 'America/Lima'), 0)
        - coalesce((select sum(importe) from devoluciones
          where registrada >= m.mes at time zone 'America/Lima'
            and registrada < (m.mes + interval '1 month') at time zone 'America/Lima'), 0) as ventas,
        coalesce((select sum(total) from compras
          where recibida_en >= m.mes at time zone 'America/Lima'
            and recibida_en < (m.mes + interval '1 month') at time zone 'America/Lima'), 0) as compras
      from meses m
    ),
    top as (
      select coalesce(p.nombre, i.descripcion) as nombre, i.tipo,
        sum(i.cantidad) as cantidad, sum(i.subtotal) as base
      from public.ventas_taller_items i
      join vigentes v on v.id = i.venta_id
      left join public.productos p on p.legacy_id = i.producto_id
      where v.registrada >= v_anio
      group by coalesce(p.nombre, i.descripcion), i.tipo
      order by sum(i.cantidad) desc, sum(i.subtotal) desc, 1
      limit 10
    ),
    cpe as (
      select c.estado, count(*) as cantidad, coalesce(sum(v.total), 0) as importe
      from public.cpe_ventas_erp c join public.ventas_taller v on v.id = c.venta_id
      where c.ambiente = 'produccion' and c.fecha_emision >= (v_anio at time zone 'America/Lima')::date
      group by c.estado
    ),
    caja as (
      select coalesce(sum(r.efectivo_esperado), 0) as efectivo, count(*) as turnos
      from public.resumen_turnos_caja r where r.cerrada is null
    ),
    cobros_hoy as (
      select c.medio, sum(c.importe) as importe from public.ventas_taller_cobros c
      join public.ventas_taller v on v.id = c.venta_id
      where c.registrado >= v_hoy and v.anulada is null
        and (not v_ruc or exists (
          select 1 from public.cpe_ventas_erp e
          where e.venta_id = v.id and e.ambiente = 'produccion' and e.estado = 'aceptado'))
      group by c.medio
    )
    select jsonb_build_object(
      'vista', p_vista,
      'generado', now(),
      'regimen_tributario', (select regimen_tributario from public.empresa where legacy_id = 'config-empresa'),
      'ruc', (select ruc from public.empresa where legacy_id = 'config-empresa'),
      'ventas_anio', coalesce((select sum(total) from vigentes where registrada >= v_anio), 0)
        - coalesce((select sum(importe) from devoluciones where registrada >= v_anio), 0),
      'ventas_cantidad_anio', (select count(*) from vigentes where registrada >= v_anio),
      'ventas_totales_anio', coalesce((select sum(total) from ventas where registrada >= v_anio), 0),
      'ventas_fiscales_anio', coalesce((select sum(total) from ventas where fiscal and registrada >= v_anio), 0),
      'ventas_hoy', coalesce((select sum(total) from vigentes where registrada >= v_hoy), 0),
      'compras_anio', coalesce((select sum(total) from compras where recibida_en >= v_anio), 0),
      'compras_cantidad_anio', (select count(*) from compras where recibida_en >= v_anio),
      'cxp_pendiente', coalesce((select sum(c.total) from public.compras_erp c where c.recibida_en is not null), 0)
        - coalesce((select sum(p.importe) from public.pagos_proveedor_erp p), 0),
      'productos_activos', (select count(*) from public.productos where activo and tipo = 'almacenable'),
      'servicios_activos', (select count(*) from public.productos where activo and tipo = 'servicio'),
      'caja_efectivo', (select efectivo from caja),
      'caja_turnos_abiertos', (select turnos from caja),
      'cobros_hoy', coalesce((select jsonb_object_agg(medio, importe) from cobros_hoy), '{}'::jsonb),
      'cpe', coalesce((select jsonb_object_agg(estado, jsonb_build_object('cantidad', cantidad, 'importe', importe)) from cpe), '{}'::jsonb),
      'doce_meses', coalesce((select jsonb_agg(jsonb_build_object(
          'mes', mes, 'ventas', ventas, 'compras', compras, 'diferencia', ventas - compras) order by mes) from serie), '[]'::jsonb),
      'top_productos', coalesce((select jsonb_agg(jsonb_build_object(
          'nombre', nombre, 'tipo', tipo, 'cantidad', cantidad, 'base', base)
          order by cantidad desc, base desc, nombre) from top), '[]'::jsonb)
    )
  );
end $$;

revoke all on function public.actualizar_regimen_tributario(text), public.dashboard_erp(text)
  from public, anon, authenticated, service_role;
grant execute on function public.actualizar_regimen_tributario(text), public.dashboard_erp(text)
  to authenticated;

-- ---------------------------------------------------------------------
-- 20261203001700_documentos_venta.sql
-- ---------------------------------------------------------------------

-- Datos para imprimir los documentos de una venta (nota de venta interna, boleta y factura).
-- Reúne en una sola lectura la venta, sus partidas, cobros, el emisor y, si existe, el CPE.
-- El CPE solo se devuelve a administración y caja, igual que su política de lectura.

create function public.documento_venta_erp(p_venta uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_rol text := privado.rol_sistema();
  v_venta public.ventas_taller;
begin
  if coalesce(v_rol, '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_venta from public.ventas_taller where id = p_venta;
  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'venta', jsonb_build_object(
      'id', v_venta.id,
      'numero', v_venta.numero,
      'cliente', v_venta.cliente,
      'documento', v_venta.documento,
      'placa', v_venta.placa,
      'subtotal', v_venta.subtotal,
      'igv', v_venta.igv,
      'total', v_venta.total,
      'registrada', v_venta.registrada,
      'anulada', v_venta.anulada,
      'telefono', (select c.telefono from public.clientes c where c.id = v_venta.cliente_mostrador_id),
      'atendido_por', (select p.nombre from public.perfiles p where p.id = v_venta.registrada_por)
    ),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'orden', i.orden, 'tipo', i.tipo, 'descripcion', i.descripcion,
        'cantidad', i.cantidad, 'subtotal', i.subtotal,
        'unidad', (select p.unidad from public.productos p where p.legacy_id = i.producto_id)
      ) order by i.orden)
      from public.ventas_taller_items i where i.venta_id = v_venta.id
    ), '[]'::jsonb),
    'cobros', coalesce((
      select jsonb_agg(jsonb_build_object('importe', c.importe, 'medio', c.medio) order by c.registrado)
      from public.ventas_taller_cobros c where c.venta_id = v_venta.id
    ), '[]'::jsonb),
    'devuelto', coalesce((
      select d.importe from public.devoluciones_mostrador d where d.venta_id = v_venta.id
    ), 0),
    'emisor', (
      select jsonb_build_object('nombre', e.nombre, 'nombre_comercial', e.nombre_comercial, 'ruc', e.ruc,
        'direccion', concat_ws(', ', nullif(e.direccion, ''), nullif(e.ciudad, '')),
        'telefono', e.telefono, 'correo', e.email)
      from public.empresa e where e.legacy_id = 'config-empresa'
    ),
    'cpe', case when v_rol in ('admin', 'caja') then (
      select jsonb_build_object('tipo', c.tipo, 'serie', c.serie, 'numero', c.numero, 'estado', c.estado,
        'ambiente', c.ambiente, 'receptor', c.receptor, 'documento', c.documento, 'direccion', c.direccion,
        'fecha_emision', c.fecha_emision, 'pdf', c.pdf)
      from public.cpe_ventas_erp c where c.venta_id = v_venta.id
    ) end
  );
end $$;

revoke all on function public.documento_venta_erp(uuid) from public, anon, authenticated, service_role;
grant execute on function public.documento_venta_erp(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 20261203001800_respuesta_cpe.sql
-- ---------------------------------------------------------------------

-- Guarda el mensaje y el hash que devuelve el proveedor electrónico (PSE/OSE) y permite
-- registrar respuestas completas. Igual que registrar_estado_cpe, solo lo ejecuta el servidor
-- con la clave de servicio: ningún usuario puede marcar un comprobante como aceptado por su cuenta.

alter table public.cpe_ventas_erp
  add column mensaje text check (length(mensaje) <= 500),
  add column hash text check (length(hash) <= 200),
  add column proveedor text check (proveedor in ('simulado', 'pse'));

create function public.registrar_respuesta_cpe(
  p_id uuid, p_estado text, p_codigo text, p_mensaje text, p_hash text,
  p_pdf text, p_xml text, p_cdr text, p_proveedor text
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_cpe public.cpe_ventas_erp;
begin
  if coalesce(p_estado, '') not in ('pendiente', 'incierto', 'aceptado', 'rechazado')
     or (p_estado = 'aceptado' and p_codigo is distinct from '0')
     or coalesce(p_proveedor, '') not in ('simulado', 'pse') then
    raise exception 'Estado fiscal inválido' using errcode = '22023';
  end if;
  select * into v_cpe from public.cpe_ventas_erp where id = p_id for update;
  if not found or v_cpe.estado not in ('enviando', 'pendiente', 'incierto') then
    return false;
  end if;
  -- Un comprobante simulado nunca puede quedar como aceptado en producción.
  if p_proveedor = 'simulado' and v_cpe.ambiente <> 'pruebas' then
    raise exception 'El modo simulado solo opera en el ambiente de pruebas' using errcode = '22023';
  end if;
  update public.cpe_ventas_erp set
    estado = p_estado,
    codigo = left(p_codigo, 24),
    mensaje = left(nullif(btrim(p_mensaje), ''), 500),
    hash = case when p_estado = 'aceptado' then left(p_hash, 200) end,
    pdf = case when p_estado = 'aceptado' then left(p_pdf, 2048) end,
    xml = case when p_estado = 'aceptado' then left(p_xml, 2048) end,
    cdr = case when p_estado = 'aceptado' then left(p_cdr, 2048) end,
    proveedor = p_proveedor,
    actualizada = now()
  where id = p_id;
  return true;
end $$;

-- Si un envío quedó a medias (corte de red), administración puede volver a consultarlo.
-- Esta función solo informa qué comprobantes requieren consulta; no cambia estados.
create function public.cpe_por_consultar() returns table (id uuid, venta_id uuid, serie text, numero integer, estado text, actualizada timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.id, c.venta_id, c.serie, c.numero, c.estado, c.actualizada
  from public.cpe_ventas_erp c
  where privado.rol_sistema() = 'admin' and c.estado in ('enviando', 'pendiente', 'incierto')
  order by c.actualizada;
$$;

revoke all on function public.registrar_respuesta_cpe(uuid, text, text, text, text, text, text, text, text),
  public.cpe_por_consultar()
  from public, anon, authenticated, service_role;
grant execute on function public.registrar_respuesta_cpe(uuid, text, text, text, text, text, text, text, text) to service_role;
grant execute on function public.cpe_por_consultar() to authenticated;

-- ---------------------------------------------------------------------
-- Registro en el historial de migraciones de Supabase (si existe)
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then
    return;
  end if;
  create temp table _migraciones_sefting (v text, n text) on commit drop;
  insert into _migraciones_sefting values
      ('20261202042200','facturacion_interna'),
      ('20261203000100','resultados_mensuales'),
      ('20261203000200','mantenimiento_desde_vehiculo'),
      ('20261203000300','reutilizar_propietario'),
      ('20261203000400','ventas_taller'),
      ('20261203000500','stock_operativo'),
      ('20261203000600','compras_erp'),
      ('20261203000700','caja_erp'),
      ('20261203000800','ventas_mostrador'),
      ('20261203001000','caja_pagos_proveedor'),
      ('20261203001100','devoluciones_mostrador'),
      ('20261203001200','repuestos_taller'),
      ('20261203001300','diagnostico_erp'),
      ('20261203001400','cpe_ventas'),
      ('20261203001500','maestros_productos'),
      ('20261203001600','dashboard_erp'),
      ('20261203001700','documentos_venta'),
      ('20261203001800','respuesta_cpe');
  if exists (select 1 from information_schema.columns
             where table_schema = 'supabase_migrations'
               and table_name = 'schema_migrations' and column_name = 'name') then
    execute 'insert into supabase_migrations.schema_migrations (version, name)
             select v, n from _migraciones_sefting m
             where not exists (select 1 from supabase_migrations.schema_migrations s where s.version = m.v)';
  else
    execute 'insert into supabase_migrations.schema_migrations (version)
             select v from _migraciones_sefting m
             where not exists (select 1 from supabase_migrations.schema_migrations s where s.version = m.v)';
  end if;
end $$;

commit;
