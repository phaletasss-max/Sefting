-- PT-05.1 · Transferencias entre almacenes en dos pasos.
--   · Enviar: sale del origen (código 11) al promedio vigente y entra al almacén virtual «en
--     tránsito» al mismo costo. El destino no la ve disponible hasta confirmarla.
--   · Recibir: sale del tránsito y entra al destino al costo con que salió del origen. Lo que no
--     llega queda como diferencia y sale del tránsito como merma (13).
--   · Anular (solo admin, antes de recibir): el tránsito devuelve todo al origen.

alter table public.almacenes add column virtual boolean not null default false;
insert into public.almacenes (id, codigo, nombre, virtual)
values (gen_random_uuid(), 'TRANSITO', 'En tránsito', true)
on conflict (codigo) do update set virtual = true, activo = true;

-- Los almacenes operativos (compras, ventas, ajustes) no incluyen el tránsito.
create or replace function privado.almacenes_stock_erp() returns table(id text)
language sql stable set search_path = '' as $$
  select a.codigo from public.almacenes a where a.activo and not a.virtual;
$$;

alter table public.movimientos_stock_erp
  drop constraint movimientos_stock_erp_tipo_check,
  add constraint movimientos_stock_erp_tipo_check check (
    tipo in ('compra', 'venta', 'devolucion', 'ajuste', 'saldo_inicial', 'transferencia', 'conteo', 'merma')
  );

create or replace function privado.tipo_sunat_stock_erp(p_tipo text, p_delta numeric) returns text
language sql immutable set search_path = '' as $$
  select case p_tipo
    when 'saldo_inicial' then '16'
    when 'compra' then '02'
    when 'venta' then '01'
    when 'devolucion' then '05'
    when 'transferencia' then '11'
    when 'merma' then '13'
    when 'conteo' then '28'
    else '99'
  end;
$$;

-- Núcleo del kardex: admite transferencias, conteos y mermas, y el tránsito para transferencias.
create or replace function privado.registrar_movimiento_stock_erp(
  p_producto text, p_almacen text, p_delta numeric, p_tipo text, p_referencia uuid,
  p_costo numeric, p_origen uuid
) returns uuid language plpgsql set search_path = '' as $$
declare
  v_saldo public.saldos_stock_erp;
  v_costo numeric := p_costo;
  v_manual boolean := p_costo is not null;
  v_valor record;
  id_movimiento uuid;
begin
  if p_referencia is null or (auth.uid() is null and p_tipo <> 'saldo_inicial')
    or p_delta is null or p_delta = 0
    or abs(p_delta) > 9999999999.9999 or scale(p_delta) > 4
    or coalesce(p_tipo, '') not in ('compra', 'venta', 'devolucion', 'ajuste', 'saldo_inicial',
      'transferencia', 'conteo', 'merma')
    or (p_tipo in ('venta', 'merma') and p_delta >= 0)
    or (p_tipo in ('compra', 'devolucion') and p_delta <= 0)
    or (p_costo is not null and (p_costo < 0 or p_costo > 99999999.999999)) then
    raise exception 'Movimiento de stock inválido' using errcode = '22023';
  end if;

  -- The legacy importer takes this same advisory lock in exclusive mode.
  perform pg_advisory_xact_lock_shared(202611300002);
  perform legacy_id from public.productos
  where legacy_id = p_producto
    and (p_tipo in ('devolucion', 'saldo_inicial', 'transferencia', 'merma') or (activo and tipo = 'almacenable')) for no key update;
  if not found then
    raise exception 'Repuesto almacenable no disponible' using errcode = '22023';
  end if;
  if not exists (select 1 from privado.almacenes_stock_erp() a where a.id = p_almacen)
    -- El almacén virtual «en tránsito» solo recibe transferencias y sus diferencias.
    and not (p_tipo in ('transferencia', 'merma') and exists (
      select 1 from public.almacenes a where a.codigo = p_almacen and a.virtual and a.activo)) then
    raise exception 'Almacén no disponible' using errcode = '22023';
  end if;

  insert into public.saldos_stock_erp (producto_id, almacen) values (p_producto, p_almacen)
  on conflict (producto_id, almacen) do nothing;
  select * into strict v_saldo from public.saldos_stock_erp
  where producto_id = p_producto and almacen = p_almacen for update;

  if p_delta > 0 and v_costo is null then
    if p_origen is not null then
      select m.costo_unitario into v_costo from public.movimientos_stock_erp m where m.id = p_origen;
    end if;
    if v_costo is null and v_saldo.costo_promedio > 0 then
      v_costo := v_saldo.costo_promedio;
    end if;
    if v_costo is null then
      select coalesce(round(p.costo, 6), 0) into v_costo from public.productos p where p.legacy_id = p_producto;
    end if;
  end if;

  select * into v_valor from privado.valorizar_stock_erp(
    v_saldo.cantidad, v_saldo.valor, v_saldo.costo_promedio, p_delta, v_costo
  );
  if p_delta < 0 and p_tipo <> 'saldo_inicial' and v_valor.saldo_cantidad < 0
    and not privado.permite_negativo_erp(p_producto) then
    raise exception 'Stock insuficiente de % en %: hay %',
      (select p.nombre from public.productos p where p.legacy_id = p_producto),
      coalesce((select a.nombre from public.almacenes a where a.codigo = p_almacen), p_almacen),
      trim_scale(v_saldo.cantidad)
      using errcode = '22023';
  end if;

  insert into public.movimientos_stock_erp (
    producto_id, almacen, variacion, tipo, referencia, registrado_por, tipo_sunat,
    costo_unitario, costo_total, saldo_cantidad, costo_promedio, saldo_valor, costo_manual, origen_id
  ) values (
    p_producto, p_almacen, p_delta, p_tipo, p_referencia,
    (select pf.id from public.perfiles pf where pf.id = auth.uid()),
    privado.tipo_sunat_stock_erp(p_tipo, p_delta),
    v_valor.costo_unitario, v_valor.costo_total, v_valor.saldo_cantidad, v_valor.costo_promedio,
    v_valor.saldo_valor, v_manual and p_origen is null, p_origen
  ) returning id into id_movimiento;

  update public.saldos_stock_erp set cantidad = v_valor.saldo_cantidad, valor = v_valor.saldo_valor,
    costo_promedio = v_valor.costo_promedio, actualizado = now()
  where producto_id = p_producto and almacen = p_almacen;
  return id_movimiento;
end $$;
-- El tránsito no se administra como almacén: no se lista, no se desactiva ni cuenta como activo.
create or replace function public.cambiar_estado_almacen_erp(p_id uuid, p_activo boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_almacen public.almacenes;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_activo is null then
    raise exception 'Indica si el almacén queda activo' using errcode = '22023';
  end if;
  select * into v_almacen from public.almacenes where id = p_id for update;
  if not found then
    raise exception 'Almacén no encontrado' using errcode = '22023';
  end if;
  if v_almacen.virtual then
    raise exception 'El almacén en tránsito no se puede desactivar' using errcode = '22023';
  end if;
  if v_almacen.activo = p_activo then return p_id; end if;
  if not p_activo then
    perform pg_advisory_xact_lock(202611300002);
    if exists (select 1 from public.saldos_stock_erp s where s.almacen = v_almacen.codigo and s.cantidad <> 0) then
      raise exception 'El almacén % tiene stock: transfiérelo o ajústalo antes de desactivarlo', v_almacen.nombre
        using errcode = '22023';
    end if;
    if (select count(*) from public.almacenes a where a.activo and not a.virtual) <= 1 then
      raise exception 'Debe quedar al menos un almacén activo' using errcode = '22023';
    end if;
  end if;
  update public.almacenes set activo = p_activo, actualizado = now() where id = p_id;
  return p_id;
end $$;

create or replace function public.listar_almacenes_erp()
returns table(id uuid, codigo text, nombre text, sede_id uuid, sede text, responsable_id uuid,
  responsable text, activo boolean, productos bigint, unidades numeric)
language sql stable security definer set search_path = '' as $$
  select a.id, a.codigo, a.nombre, a.sede_id, s.nombre, a.responsable_id, p.nombre, a.activo,
    (select count(*) from public.saldos_stock_erp x where x.almacen = a.codigo and x.cantidad <> 0),
    coalesce((select sum(x.cantidad) from public.saldos_stock_erp x where x.almacen = a.codigo), 0)
  from public.almacenes a
  left join public.sedes s on s.id = a.sede_id
  left join public.perfiles p on p.id = a.responsable_id
  where (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja') and not a.virtual
  order by a.activo desc, a.nombre, a.codigo;
$$;


create table public.transferencias_erp (
  id uuid primary key,
  numero bigint generated always as identity unique,
  origen text not null,
  destino text not null check (destino <> origen),
  estado text not null default 'enviada'
    check (estado in ('enviada', 'recibida', 'recibida_con_diferencias', 'anulada')),
  nota text check (length(nota) <= 240),
  enviada timestamptz not null default now(),
  enviada_por uuid not null references public.perfiles(id),
  recibida timestamptz,
  recibida_por uuid references public.perfiles(id),
  nota_recepcion text check (length(nota_recepcion) <= 240),
  anulada timestamptz,
  anulada_por uuid references public.perfiles(id),
  motivo_anulacion text check (length(motivo_anulacion) <= 240)
);
create index transferencias_erp_estado_idx on public.transferencias_erp (estado, enviada desc);

create table public.transferencia_lineas_erp (
  id uuid primary key default gen_random_uuid(),
  transferencia_id uuid not null references public.transferencias_erp(id),
  orden integer not null,
  producto_id text not null references public.productos(legacy_id),
  cantidad numeric(14,4) not null check (cantidad > 0),
  recibida numeric(14,4) check (recibida >= 0 and recibida <= cantidad),
  costo_unitario numeric(14,6),
  salida_id uuid references public.movimientos_stock_erp(id),
  unique (transferencia_id, orden),
  unique (transferencia_id, producto_id)
);

do $$
declare tabla text;
begin
  foreach tabla in array array['transferencias_erp', 'transferencia_lineas_erp'] loop
    execute format('alter table public.%I enable row level security', tabla);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', tabla);
    execute format('grant select on public.%I to authenticated', tabla);
    execute format('create trigger auditoria_%s after insert or update on public.%I for each row execute function privado.registrar_auditoria()', tabla, tabla);
  end loop;
end $$;
create policy transferencias_erp_lectura on public.transferencias_erp for select to authenticated
  using ((select privado.rol_sistema()) in ('admin', 'vendedor', 'caja'));
create policy transferencia_lineas_erp_lectura on public.transferencia_lineas_erp for select to authenticated
  using ((select privado.rol_sistema()) in ('admin', 'vendedor', 'caja'));

create function public.enviar_transferencia_erp(
  p_id uuid, p_origen text, p_destino text, p_lineas jsonb, p_nota text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_existente public.transferencias_erp;
  v_linea jsonb;
  v_posicion bigint;
  v_cantidad numeric;
  v_salida uuid;
  v_nota text := nullif(btrim(coalesce(p_nota, '')), '');
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or jsonb_typeof(p_lineas) is distinct from 'array'
    or jsonb_array_length(p_lineas) not between 1 and 50 then
    raise exception 'Registra entre una y cincuenta líneas' using errcode = '22023';
  end if;
  if length(v_nota) > 240 then
    raise exception 'La nota admite hasta 240 caracteres' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('transferencia:' || p_id::text, 0));
  select * into v_existente from public.transferencias_erp where id = p_id;
  if found then
    if v_existente.origen = p_origen and v_existente.destino = p_destino
      and v_existente.enviada_por = auth.uid() then
      return p_id;
    end if;
    raise exception 'La solicitud ya se usó para otra transferencia' using errcode = '22023';
  end if;
  if not exists (select 1 from privado.almacenes_stock_erp() a where a.id = p_origen)
    or not exists (select 1 from privado.almacenes_stock_erp() a where a.id = p_destino) then
    raise exception 'Elige almacenes de origen y destino activos' using errcode = '22023';
  end if;
  if p_origen = p_destino then
    raise exception 'El origen y el destino deben ser distintos' using errcode = '22023';
  end if;

  insert into public.transferencias_erp (id, origen, destino, nota, enviada_por)
  values (p_id, p_origen, p_destino, v_nota, auth.uid());

  for v_linea, v_posicion in select value, ordinality from jsonb_array_elements(p_lineas) with ordinality
    order by value->>'producto' collate "C"
  loop
    if coalesce(length(v_linea->>'producto'), 0) not between 1 and 250
      or coalesce(v_linea->>'cantidad', '') !~ '^[0-9]{1,10}(\.[0-9]{1,4})?$'
      or (v_linea->>'cantidad')::numeric <= 0 then
      raise exception 'Revisa el repuesto y la cantidad de cada línea' using errcode = '22023';
    end if;
    if exists (select 1 from public.transferencia_lineas_erp l
      where l.transferencia_id = p_id and l.producto_id = v_linea->>'producto') then
      raise exception 'Cada repuesto va en una sola línea' using errcode = '22023';
    end if;
    v_cantidad := (v_linea->>'cantidad')::numeric;
    v_salida := privado.registrar_movimiento_stock_erp(v_linea->>'producto', p_origen, -v_cantidad,
      'transferencia', p_id, null, null);
    perform privado.registrar_movimiento_stock_erp(v_linea->>'producto', 'TRANSITO', v_cantidad,
      'transferencia', p_id, null, v_salida);
    insert into public.transferencia_lineas_erp (transferencia_id, orden, producto_id, cantidad, costo_unitario, salida_id)
    select p_id, v_posicion::int, v_linea->>'producto', v_cantidad, m.costo_unitario, v_salida
    from public.movimientos_stock_erp m where m.id = v_salida;
  end loop;
  return p_id;
end $$;

-- p_lineas: [{producto, recibida}]; lo no indicado se considera recibido completo.
create function public.recibir_transferencia_erp(p_id uuid, p_lineas jsonb, p_nota text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_transferencia public.transferencias_erp;
  v_linea public.transferencia_lineas_erp;
  v_recibida numeric;
  v_texto text;
  v_nota text := nullif(btrim(coalesce(p_nota, '')), '');
  v_diferencias boolean := false;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_lineas is not null and jsonb_typeof(p_lineas) is distinct from 'array' then
    raise exception 'Detalle de recepción inválido' using errcode = '22023';
  end if;
  if length(v_nota) > 240 then
    raise exception 'La nota admite hasta 240 caracteres' using errcode = '22023';
  end if;
  select * into v_transferencia from public.transferencias_erp where id = p_id for update;
  if not found then
    raise exception 'Transferencia no encontrada' using errcode = '22023';
  end if;
  if v_transferencia.estado in ('recibida', 'recibida_con_diferencias') then
    return v_transferencia.estado;
  end if;
  if v_transferencia.estado <> 'enviada' then
    raise exception 'La transferencia está anulada' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(coalesce(p_lineas, '[]'::jsonb)) e
    where not exists (select 1 from public.transferencia_lineas_erp l
      where l.transferencia_id = p_id and l.producto_id = e->>'producto')
  ) then
    raise exception 'La recepción incluye un repuesto que no se envió' using errcode = '22023';
  end if;

  for v_linea in select * from public.transferencia_lineas_erp where transferencia_id = p_id
    order by producto_id collate "C" for update
  loop
    select e->>'recibida' into v_texto from jsonb_array_elements(coalesce(p_lineas, '[]'::jsonb)) e
    where e->>'producto' = v_linea.producto_id limit 1;
    if v_texto is null then
      v_recibida := v_linea.cantidad;
    elsif v_texto !~ '^[0-9]{1,10}(\.[0-9]{1,4})?$' or v_texto::numeric > v_linea.cantidad then
      raise exception 'La cantidad recibida debe estar entre 0 y lo enviado' using errcode = '22023';
    else
      v_recibida := v_texto::numeric;
    end if;
    if v_recibida > 0 then
      perform privado.registrar_movimiento_stock_erp(v_linea.producto_id, 'TRANSITO', -v_recibida,
        'transferencia', p_id, null, null);
      perform privado.registrar_movimiento_stock_erp(v_linea.producto_id, v_transferencia.destino, v_recibida,
        'transferencia', p_id, null, v_linea.salida_id);
    end if;
    if v_recibida < v_linea.cantidad then
      v_diferencias := true;
      perform privado.registrar_movimiento_stock_erp(v_linea.producto_id, 'TRANSITO',
        -(v_linea.cantidad - v_recibida), 'merma', p_id, null, null);
    end if;
    update public.transferencia_lineas_erp set recibida = v_recibida where id = v_linea.id;
  end loop;
  if v_diferencias and v_nota is null then
    raise exception 'Explica la diferencia en la nota de recepción' using errcode = '22023';
  end if;
  update public.transferencias_erp set estado = case when v_diferencias then 'recibida_con_diferencias' else 'recibida' end,
    recibida = now(), recibida_por = auth.uid(), nota_recepcion = v_nota
  where id = p_id;
  return case when v_diferencias then 'recibida_con_diferencias' else 'recibida' end;
end $$;

create function public.anular_transferencia_erp(p_id uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_transferencia public.transferencias_erp;
  v_linea public.transferencia_lineas_erp;
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo de la anulación' using errcode = '22023';
  end if;
  select * into v_transferencia from public.transferencias_erp where id = p_id for update;
  if not found then
    raise exception 'Transferencia no encontrada' using errcode = '22023';
  end if;
  if v_transferencia.estado = 'anulada' then return; end if;
  if v_transferencia.estado <> 'enviada' then
    raise exception 'La transferencia ya se recibió' using errcode = '22023';
  end if;
  for v_linea in select * from public.transferencia_lineas_erp where transferencia_id = p_id
    order by producto_id collate "C"
  loop
    perform privado.registrar_movimiento_stock_erp(v_linea.producto_id, 'TRANSITO', -v_linea.cantidad,
      'transferencia', p_id, null, null);
    perform privado.registrar_movimiento_stock_erp(v_linea.producto_id, v_transferencia.origen, v_linea.cantidad,
      'transferencia', p_id, null, v_linea.salida_id);
  end loop;
  update public.transferencias_erp set estado = 'anulada', anulada = now(), anulada_por = auth.uid(),
    motivo_anulacion = v_motivo
  where id = p_id;
end $$;

-- El kardex muestra el documento de la transferencia (TR-n).
create or replace function privado.documento_movimiento_erp(p_tipo text, p_referencia uuid)
returns table(tipo_doc text, serie text, numero text, etiqueta text)
language plpgsql stable set search_path = '' as $$
declare
  v_compra public.compras_erp;
  v_venta public.ventas_taller;
  v_cpe public.cpe_ventas_erp;
  v_transferencia public.transferencias_erp;
begin
  if p_tipo = 'compra' then
    select * into v_compra from public.compras_erp c where c.id = p_referencia;
    if found then
      if v_compra.referencia_proveedor ~ '^[A-Z0-9]{4}-[0-9]{1,8}$' then
        tipo_doc := '01';
        serie := split_part(v_compra.referencia_proveedor, '-', 1);
        numero := split_part(v_compra.referencia_proveedor, '-', 2);
      else
        tipo_doc := '00'; serie := 'OC'; numero := v_compra.numero::text;
      end if;
      etiqueta := concat_ws(' · ', 'OC-' || v_compra.numero, v_compra.referencia_proveedor);
      return next; return;
    end if;
  elsif p_tipo in ('venta', 'devolucion') then
    select * into v_venta from public.ventas_taller v where v.id = p_referencia;
    if found then
      select * into v_cpe from public.cpe_ventas_erp c where c.venta_id = p_referencia;
      if found then
        tipo_doc := case v_cpe.tipo when 'factura' then '01' else '03' end;
        serie := v_cpe.serie; numero := v_cpe.numero::text;
        etiqueta := v_cpe.serie || '-' || v_cpe.numero;
      else
        tipo_doc := '00'; serie := 'NV'; numero := v_venta.numero::text;
        etiqueta := 'NV-' || v_venta.numero;
      end if;
      if p_tipo = 'devolucion' then etiqueta := 'Devolución de ' || etiqueta; end if;
      return next; return;
    end if;
  elsif p_tipo in ('transferencia', 'merma') then
    select * into v_transferencia from public.transferencias_erp t where t.id = p_referencia;
    if found then
      tipo_doc := '00'; serie := 'TR'; numero := v_transferencia.numero::text;
      etiqueta := 'TR-' || v_transferencia.numero || ' · ' || v_transferencia.origen || ' → ' || v_transferencia.destino;
      if p_tipo = 'merma' then etiqueta := 'Diferencia de ' || etiqueta; end if;
      return next; return;
    end if;
  elsif p_tipo = 'saldo_inicial' then
    tipo_doc := '00'; serie := 'SI'; etiqueta := 'Saldo importado';
    return next; return;
  elsif p_tipo = 'ajuste' then
    tipo_doc := '00'; serie := 'AJ'; etiqueta := 'Ajuste manual';
    return next; return;
  end if;
  tipo_doc := '00'; etiqueta := p_tipo;
  return next;
end $$;

revoke all on function public.enviar_transferencia_erp(uuid, text, text, jsonb, text),
  public.recibir_transferencia_erp(uuid, jsonb, text), public.anular_transferencia_erp(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.enviar_transferencia_erp(uuid, text, text, jsonb, text),
  public.recibir_transferencia_erp(uuid, jsonb, text), public.anular_transferencia_erp(uuid, text)
  to authenticated;
