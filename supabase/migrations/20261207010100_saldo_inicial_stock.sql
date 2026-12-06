-- PT-01.2 · Saldo inicial desde lo importado: el stock es la suma de los movimientos.
--   · Cada existencia importada entra como movimiento 16 (saldo inicial) al costo del maestro
--     (0 si no tiene; el diagnóstico lista esos productos).
--   · Los movimientos anteriores se valorizan en orden a partir de ese saldo inicial.
--   · Las consultas de stock leen saldos_stock_erp. existencias y stock_operativo_saldos quedan
--     solo de consulta histórica; una importación nueva genera su propio movimiento 16.

alter table public.movimientos_stock_erp
  alter column registrado_por drop not null,
  add constraint movimientos_stock_erp_registrado_por check (registrado_por is not null or tipo = 'saldo_inicial');

-- Recalcula en orden (fecha, secuencia) los costos y saldos de un producto en un almacén desde
-- p_desde. Las entradas de compra, saldo inicial o con costo indicado conservan su costo; las que
-- tienen origen toman el costo del origen; el resto entra al promedio vigente. Las salidas salen
-- al promedio. Devuelve los movimientos que cambiaron.
create function privado.recalcular_kardex_erp(
  p_producto text, p_almacen text, p_desde timestamptz, p_validar boolean
) returns table(id uuid, antes jsonb, despues jsonb)
language plpgsql set search_path = '' as $$
declare
  v_cantidad numeric := 0;
  v_valor numeric := 0;
  v_promedio numeric := 0;
  v_costo_maestro numeric;
  v_mov public.movimientos_stock_erp;
  v_costo numeric;
  v_res record;
begin
  select coalesce(round(p.costo, 6), 0) into v_costo_maestro from public.productos p where p.legacy_id = p_producto;
  insert into public.saldos_stock_erp (producto_id, almacen) values (p_producto, p_almacen)
  on conflict (producto_id, almacen) do nothing;
  perform 1 from public.saldos_stock_erp s where s.producto_id = p_producto and s.almacen = p_almacen for update;

  select coalesce(m.saldo_cantidad, 0), coalesce(m.saldo_valor, 0), coalesce(m.costo_promedio, 0)
  into v_cantidad, v_valor, v_promedio
  from public.movimientos_stock_erp m
  where m.producto_id = p_producto and m.almacen = p_almacen and m.fecha < p_desde
  order by m.fecha desc, m.secuencia desc limit 1;
  if not found then
    v_cantidad := 0; v_valor := 0; v_promedio := 0;
  end if;

  for v_mov in
    select m.* from public.movimientos_stock_erp m
    where m.producto_id = p_producto and m.almacen = p_almacen and m.fecha >= p_desde
    order by m.fecha, m.secuencia for update
  loop
    v_costo := null;
    if v_mov.variacion > 0 then
      if v_mov.origen_id is not null then
        select o.costo_unitario into v_costo from public.movimientos_stock_erp o where o.id = v_mov.origen_id;
      elsif v_mov.costo_manual then
        v_costo := v_mov.costo_unitario;
      end if;
      if v_costo is null and v_promedio > 0 then v_costo := v_promedio; end if;
      if v_costo is null then v_costo := v_costo_maestro; end if;
    end if;
    select * into v_res from privado.valorizar_stock_erp(v_cantidad, v_valor, v_promedio, v_mov.variacion, v_costo);
    if p_validar and v_mov.variacion < 0 and v_res.saldo_cantidad < 0 and not privado.permite_negativo_erp(p_producto) then
      raise exception 'Stock insuficiente: el % el saldo queda en %',
        to_char(v_mov.fecha at time zone 'America/Lima', 'DD/MM/YYYY HH24:MI'), v_res.saldo_cantidad
        using errcode = '22023';
    end if;
    if v_mov.costo_unitario is distinct from v_res.costo_unitario
      or v_mov.costo_total is distinct from v_res.costo_total
      or v_mov.saldo_cantidad is distinct from v_res.saldo_cantidad
      or v_mov.costo_promedio is distinct from v_res.costo_promedio
      or v_mov.saldo_valor is distinct from v_res.saldo_valor
      or v_mov.tipo_sunat is null then
      update public.movimientos_stock_erp m set costo_unitario = v_res.costo_unitario,
        costo_total = v_res.costo_total, saldo_cantidad = v_res.saldo_cantidad,
        costo_promedio = v_res.costo_promedio, saldo_valor = v_res.saldo_valor,
        tipo_sunat = coalesce(m.tipo_sunat, privado.tipo_sunat_stock_erp(m.tipo, m.variacion))
      where m.id = v_mov.id;
      id := v_mov.id;
      antes := jsonb_build_object('costo_unitario', v_mov.costo_unitario, 'costo_total', v_mov.costo_total,
        'saldo_cantidad', v_mov.saldo_cantidad, 'costo_promedio', v_mov.costo_promedio, 'saldo_valor', v_mov.saldo_valor);
      despues := jsonb_build_object('costo_unitario', v_res.costo_unitario, 'costo_total', v_res.costo_total,
        'saldo_cantidad', v_res.saldo_cantidad, 'costo_promedio', v_res.costo_promedio, 'saldo_valor', v_res.saldo_valor);
      return next;
    end if;
    v_cantidad := v_res.saldo_cantidad;
    v_valor := v_res.saldo_valor;
    v_promedio := v_res.costo_promedio;
  end loop;

  update public.saldos_stock_erp s set cantidad = v_cantidad, valor = v_valor, costo_promedio = v_promedio,
    actualizado = now()
  where s.producto_id = p_producto and s.almacen = p_almacen;
end $$;

-- Hasta PT-02.3 ningún producto admite saldo negativo.
create function privado.permite_negativo_erp(p_producto text) returns boolean
language sql stable set search_path = '' as $$ select false $$;

-- Movimientos previos: las compras toman el costo de su línea y las devoluciones su venta de origen.
update public.movimientos_stock_erp m set costo_unitario = l.costo_unitario, costo_manual = true
from public.lineas_compra_erp l
where m.tipo = 'compra' and m.costo_unitario is null and l.compra_id = m.referencia
  and l.producto = m.producto_id and l.almacen = m.almacen;

update public.movimientos_stock_erp d set origen_id = (
  select v.id from public.movimientos_stock_erp v
  where v.tipo = 'venta' and v.referencia = d.referencia and v.producto_id = d.producto_id
    and v.almacen = d.almacen and (v.fecha, v.secuencia) < (d.fecha, d.secuencia)
  order by v.fecha desc, v.secuencia desc limit 1
) where d.tipo = 'devolucion' and d.origen_id is null;

-- Saldo inicial: lo importado, un segundo antes del primer movimiento operativo.
insert into public.movimientos_stock_erp (
  producto_id, almacen, variacion, tipo, referencia, registrado_por, fecha, tipo_sunat,
  costo_unitario, costo_manual, nota
)
select e.producto_legacy_id, e.almacen_legacy_id, round(sum(e.fisico), 4), 'saldo_inicial',
  md5('saldo-inicial:' || e.producto_legacy_id || '|' || e.almacen_legacy_id)::uuid, null,
  coalesce((select min(m.fecha) from public.movimientos_stock_erp m), now()) - interval '1 second',
  '16', coalesce(round(max(p.costo), 6), 0), true, 'Saldo importado del sistema anterior'
from public.existencias e
join public.productos p on p.legacy_id = e.producto_legacy_id
group by e.producto_legacy_id, e.almacen_legacy_id
having round(sum(e.fisico), 4) <> 0;

do $$
declare v_par record;
begin
  for v_par in select distinct m.producto_id, m.almacen from public.movimientos_stock_erp m
    order by 1, 2 loop
    perform privado.recalcular_kardex_erp(v_par.producto_id, v_par.almacen, '-infinity', false);
  end loop;
end $$;

-- Núcleo del kardex: desde aquí el saldo vive solo en saldos_stock_erp.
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
    or coalesce(p_tipo, '') not in ('compra', 'venta', 'devolucion', 'ajuste', 'saldo_inicial')
    or (p_tipo = 'venta' and p_delta >= 0)
    or (p_tipo in ('compra', 'devolucion') and p_delta <= 0)
    or (p_costo is not null and (p_costo < 0 or p_costo > 99999999.999999)) then
    raise exception 'Movimiento de stock inválido' using errcode = '22023';
  end if;

  -- The legacy importer takes this same advisory lock in exclusive mode.
  perform pg_advisory_xact_lock_shared(202611300002);
  perform legacy_id from public.productos
  where legacy_id = p_producto
    and (p_tipo in ('devolucion', 'saldo_inicial') or (activo and tipo = 'almacenable')) for no key update;
  if not found then
    raise exception 'Repuesto almacenable no disponible' using errcode = '22023';
  end if;
  if not exists (select 1 from privado.almacenes_stock_erp() a where a.id = p_almacen) then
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
    raise exception 'Stock insuficiente' using errcode = '22023';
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

-- Almacenes: los importados y los que ya tienen saldo.
create or replace function privado.almacenes_stock_erp() returns table(id text)
language sql stable set search_path = '' as $$
  with almacenes as (
    select almacen_legacy_id as id from public.existencias where length(btrim(almacen_legacy_id)) > 0
    union
    select almacen from public.saldos_stock_erp
  )
  select id from almacenes
  union all
  select 'principal'::text where not exists (select 1 from almacenes);
$$;

-- Una importación nueva entra al kardex como saldo inicial (o su corrección) al costo del maestro.
create function privado.saldo_inicial_desde_existencias() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_costo numeric;
begin
  if tg_op <> 'INSERT' and round(old.fisico, 4) <> 0 and (tg_op = 'DELETE'
    or old.producto_legacy_id <> new.producto_legacy_id or old.almacen_legacy_id <> new.almacen_legacy_id
    or old.fisico <> new.fisico) then
    perform privado.registrar_movimiento_stock_erp(old.producto_legacy_id, old.almacen_legacy_id,
      -round(old.fisico, 4), 'saldo_inicial',
      md5('saldo-inicial:' || old.producto_legacy_id || '|' || old.almacen_legacy_id)::uuid, null, null);
  end if;
  if tg_op <> 'DELETE' and round(new.fisico, 4) <> 0 and (tg_op = 'INSERT'
    or old.producto_legacy_id <> new.producto_legacy_id or old.almacen_legacy_id <> new.almacen_legacy_id
    or old.fisico <> new.fisico) then
    select coalesce(round(p.costo, 6), 0) into v_costo from public.productos p where p.legacy_id = new.producto_legacy_id;
    perform privado.registrar_movimiento_stock_erp(new.producto_legacy_id, new.almacen_legacy_id,
      round(new.fisico, 4), 'saldo_inicial',
      md5('saldo-inicial:' || new.producto_legacy_id || '|' || new.almacen_legacy_id)::uuid, v_costo, null);
  end if;
  return null;
end $$;

create trigger saldo_inicial_desde_existencias after insert or update or delete on public.existencias
  for each row execute function privado.saldo_inicial_desde_existencias();

-- La apertura de un repuesto se protege en cuanto tiene movimientos operativos.
create or replace function privado.proteger_apertura_stock_erp() returns trigger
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
    select 1 from public.movimientos_stock_erp m
    where m.producto_id = old.producto_legacy_id and m.almacen = old.almacen_legacy_id and m.tipo <> 'saldo_inicial'
  )) or (tg_op <> 'DELETE' and exists (
    select 1 from public.movimientos_stock_erp m
    where m.producto_id = new.producto_legacy_id and m.almacen = new.almacen_legacy_id and m.tipo <> 'saldo_inicial'
  )) then
    raise exception 'La apertura de un repuesto con movimientos no se puede volver a importar' using errcode = '22023';
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

-- Consultas de stock: leen el saldo del kardex.
create or replace function privado.buscar_stock_erp(p_termino text, p_solo_vendible boolean)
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
  select p.legacy_id, p.nombre, p.unidad, a.id, coalesce(s.cantidad, 0)::numeric, p.precio
  from productos p cross join privado.almacenes_stock_erp() a
  left join public.saldos_stock_erp s on s.producto_id = p.legacy_id and s.almacen = a.id
  where not p_solo_vendible or coalesce(s.cantidad, 0) >= 0.001
  order by (p.legacy_id = btrim(p_termino)) desc nulls last, p.nombre, p.legacy_id, a.id
  limit case when p_solo_vendible then 40 else null end;
$$;

create or replace function public.consultar_existencias_sistema(termino text, pagina integer)
returns table(nombre text, categoria text, marca text, unidad text, existencia numeric)
language sql stable security definer set search_path = '' as $$
  select p.nombre, p.categoria, p.marca, p.unidad,
    coalesce((select sum(s.cantidad) from public.saldos_stock_erp s where s.producto_id = p.legacy_id), 0)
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

-- El catálogo público marca como disponible lo que tiene saldo en el kardex.
create or replace view public.catalogo_publico with (security_barrier = true) as
  select p.slug, p.nombre, p.categoria, p.marca, p.descripcion, p.unidad, true as disponible
  from public.productos p
  join (
    select producto_id from public.saldos_stock_erp
    group by producto_id having sum(cantidad) > 0
  ) e on e.producto_id = p.legacy_id
  where p.activo and p.tipo = 'almacenable' and p.slug is not null and p.nombre <> '';

-- Diagnóstico del inventario: el saldo cuadra con la suma de movimientos y todo tiene costo.
create function public.diagnostico_inventario_erp() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return (
    with sumas as (
      select m.producto_id, m.almacen, sum(m.variacion) as cantidad,
        sum(case when m.variacion > 0 then m.costo_total else -m.costo_total end) as valor
      from public.movimientos_stock_erp m group by m.producto_id, m.almacen
    ),
    diferencias as (
      select coalesce(s.producto_id, x.producto_id) as producto_id, coalesce(s.almacen, x.almacen) as almacen,
        coalesce(s.cantidad, 0) as movimientos, coalesce(x.cantidad, 0) as saldo,
        coalesce(s.valor, 0) as valor_movimientos, coalesce(x.valor, 0) as valor_saldo
      from sumas s full join public.saldos_stock_erp x on x.producto_id = s.producto_id and x.almacen = s.almacen
    ),
    sin_costo as (
      select p.legacy_id, p.nombre from public.productos p
      where p.tipo = 'almacenable' and coalesce(p.costo, 0) = 0
        and exists (select 1 from public.saldos_stock_erp s where s.producto_id = p.legacy_id and s.cantidad <> 0)
    )
    select jsonb_build_object(
      'stock_cuadra', not exists (select 1 from diferencias where movimientos <> saldo),
      'valor_cuadra', not exists (select 1 from diferencias where valor_movimientos <> valor_saldo),
      'movimientos_sin_costo', (select count(*) from public.movimientos_stock_erp where costo_unitario is null),
      'productos_sin_costo', (select count(*) from sin_costo),
      'productos_sin_costo_muestra', coalesce((select jsonb_agg(jsonb_build_object('id', legacy_id, 'nombre', nombre)
        order by nombre) from (select * from sin_costo order by nombre limit 20) t), '[]'::jsonb),
      'saldo_inicial', (select count(*) from public.movimientos_stock_erp where tipo = 'saldo_inicial')
    )
  );
end $$;

revoke all on function privado.recalcular_kardex_erp(text, text, timestamptz, boolean),
  privado.permite_negativo_erp(text), privado.saldo_inicial_desde_existencias(),
  public.diagnostico_inventario_erp()
  from public, anon, authenticated, service_role;
grant execute on function public.diagnostico_inventario_erp() to authenticated;
