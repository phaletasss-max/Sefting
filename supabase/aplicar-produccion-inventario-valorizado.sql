-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (15 archivos)
-- 20261207010000_kardex_valorizado.sql … 20261207011400_aprobar_conteo.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.aprobar_cotizacion(uuid,text,text)') is not null and exists (select 1 from information_schema.columns where table_schema='public' and table_name='visitas' and column_name='cotizacion_aprobada_id')) then
    raise exception 'Falta una migración anterior (20261206000400_cotizacion_visita). Aplica primero las migraciones previas.';
  end if;
  if to_regclass('public.saldos_stock_erp') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207010000_kardex_valorizado.sql
-- ---------------------------------------------------------------------

-- PT-01.1 · Kardex valorizado: cada movimiento guarda su costo y el saldo que deja.
-- Método: promedio ponderado móvil.
--   · Una entrada recalcula costo_promedio = (valor + cantidad · costo) / (saldo + cantidad).
--   · Una salida sale al promedio vigente y no lo cambia.
--   · Con saldo cero el promedio queda en el último valor y el valor del saldo queda en 0.
-- privado.mover_stock_erp conserva su firma: las compras toman el costo de su línea y las
-- devoluciones el costo con que salió la venta, así que ventas, compras y devoluciones no cambian.

alter table public.movimientos_stock_erp
  add column secuencia bigint generated always as identity,
  add column fecha timestamptz,
  add column tipo_sunat text check (tipo_sunat ~ '^[0-9]{2}$'),
  add column costo_unitario numeric(14,6) check (costo_unitario >= 0),
  add column costo_total numeric(12,2),
  add column saldo_cantidad numeric(14,4),
  add column costo_promedio numeric(14,6) check (costo_promedio >= 0),
  add column saldo_valor numeric(12,2),
  add column costo_manual boolean not null default false,
  add column origen_id uuid references public.movimientos_stock_erp(id),
  add column nota text check (length(nota) <= 240);

update public.movimientos_stock_erp set fecha = registrado,
  tipo_sunat = case tipo when 'compra' then '02' when 'venta' then '01' when 'devolucion' then '05' else '99' end;
alter table public.movimientos_stock_erp
  alter column fecha set default now(),
  alter column fecha set not null,
  drop constraint movimientos_stock_erp_tipo_check,
  add constraint movimientos_stock_erp_tipo_check check (
    tipo in ('compra', 'venta', 'devolucion', 'ajuste', 'saldo_inicial', 'transferencia', 'conteo')
  );

create index movimientos_stock_erp_kardex_idx on public.movimientos_stock_erp (producto_id, almacen, fecha, secuencia);
create index movimientos_stock_erp_referencia_idx on public.movimientos_stock_erp (referencia);

create table public.saldos_stock_erp (
  producto_id text not null references public.productos(legacy_id),
  almacen text not null,
  cantidad numeric(14,4) not null default 0,
  costo_promedio numeric(14,6) not null default 0 check (costo_promedio >= 0),
  valor numeric(12,2) not null default 0,
  actualizado timestamptz not null default now(),
  primary key (producto_id, almacen)
);

alter table public.saldos_stock_erp enable row level security;
revoke all on public.saldos_stock_erp from public, anon, authenticated, service_role;
grant select on public.saldos_stock_erp to authenticated;
-- El saldo valorizado muestra costos: solo administración lo lee directamente.
create policy saldos_stock_erp_lectura on public.saldos_stock_erp for select to authenticated
  using ((select privado.rol_sistema()) = 'admin');

-- Código de la Tabla 12 de SUNAT para cada tipo interno de movimiento.
create function privado.tipo_sunat_stock_erp(p_tipo text, p_delta numeric) returns text
language sql immutable set search_path = '' as $$
  select case p_tipo
    when 'saldo_inicial' then '16'
    when 'compra' then '02'
    when 'venta' then '01'
    when 'devolucion' then '05'
    when 'transferencia' then '11'
    when 'conteo' then '28'
    else '99'
  end;
$$;

-- Aplica un movimiento al saldo (cantidad, valor, promedio) con promedio ponderado móvil.
create function privado.valorizar_stock_erp(
  p_cantidad numeric, p_valor numeric, p_promedio numeric, p_delta numeric, p_costo numeric,
  out costo_unitario numeric, out costo_total numeric, out saldo_cantidad numeric,
  out costo_promedio numeric, out saldo_valor numeric
) language plpgsql immutable set search_path = '' as $$
begin
  saldo_cantidad := p_cantidad + p_delta;
  if p_delta > 0 then
    costo_unitario := round(greatest(coalesce(p_costo, p_promedio, 0), 0), 6);
    costo_total := round(p_delta * costo_unitario, 2);
    saldo_valor := p_valor + costo_total;
    costo_promedio := case when saldo_cantidad > 0 then round(saldo_valor / saldo_cantidad, 6)
      else costo_unitario end;
  else
    costo_unitario := round(greatest(coalesce(p_promedio, 0), 0), 6);
    if saldo_cantidad = 0 and p_cantidad > 0 then
      -- La última unidad se lleva el valor restante: el saldo queda en cero sin residuos de redondeo.
      costo_total := p_valor;
      saldo_valor := 0;
    else
      costo_total := round(-p_delta * costo_unitario, 2);
      saldo_valor := p_valor - costo_total;
    end if;
    costo_promedio := round(greatest(coalesce(p_promedio, 0), 0), 6);
  end if;
end $$;

-- Núcleo del kardex: valida, bloquea el saldo, valoriza y registra el movimiento.
-- p_costo: costo unitario de una entrada (null = promedio vigente o costo del maestro).
-- p_origen: movimiento del que toma su costo una entrada (devolución o transferencia).
create function privado.registrar_movimiento_stock_erp(
  p_producto text, p_almacen text, p_delta numeric, p_tipo text, p_referencia uuid,
  p_costo numeric, p_origen uuid
) returns uuid language plpgsql set search_path = '' as $$
declare
  saldo_apertura numeric;
  ajuste_nuevo numeric;
  v_saldo public.saldos_stock_erp;
  v_costo numeric := p_costo;
  v_manual boolean := p_costo is not null;
  v_valor record;
  id_movimiento uuid;
begin
  if p_referencia is null or auth.uid() is null or p_delta is null or p_delta = 0
    or abs(p_delta) > 9999999999.9999 or scale(p_delta) > 4
    or coalesce(p_tipo, '') not in ('compra', 'venta', 'devolucion', 'ajuste')
    or (p_tipo = 'venta' and p_delta >= 0)
    or (p_tipo in ('compra', 'devolucion') and p_delta <= 0)
    or (p_costo is not null and (p_costo < 0 or p_costo > 99999999.999999)) then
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

  insert into public.movimientos_stock_erp (
    producto_id, almacen, variacion, tipo, referencia, registrado_por, tipo_sunat,
    costo_unitario, costo_total, saldo_cantidad, costo_promedio, saldo_valor, costo_manual, origen_id
  ) values (
    p_producto, p_almacen, p_delta, p_tipo, p_referencia, auth.uid(), privado.tipo_sunat_stock_erp(p_tipo, p_delta),
    v_valor.costo_unitario, v_valor.costo_total, v_valor.saldo_cantidad, v_valor.costo_promedio,
    v_valor.saldo_valor, v_manual and p_origen is null, p_origen
  ) returning id into id_movimiento;

  update public.saldos_stock_erp set cantidad = v_valor.saldo_cantidad, valor = v_valor.saldo_valor,
    costo_promedio = v_valor.costo_promedio, actualizado = now()
  where producto_id = p_producto and almacen = p_almacen;
  return id_movimiento;
end $$;

-- Firma conocida por ventas, compras y devoluciones. Deriva el costo de cada entrada:
--   · compra: costo unitario de la línea de la orden (código 02);
--   · devolución o anulación: costo con que salió la venta original (código 05);
--   · ajuste positivo: promedio vigente (o costo del maestro si aún no hay promedio).
create or replace function privado.mover_stock_erp(
  p_producto text, p_almacen text, p_delta numeric, p_tipo text, p_referencia uuid
) returns uuid language plpgsql set search_path = '' as $$
declare
  v_costo numeric;
  v_origen uuid;
begin
  if p_tipo = 'compra' then
    select l.costo_unitario into v_costo from public.lineas_compra_erp l
    where l.compra_id = p_referencia and l.producto = p_producto and l.almacen = p_almacen
    order by l.orden limit 1;
  elsif p_tipo = 'devolucion' then
    select m.id into v_origen from public.movimientos_stock_erp m
    where m.tipo = 'venta' and m.referencia = p_referencia and m.producto_id = p_producto
      and m.almacen = p_almacen and m.costo_unitario is not null
    order by m.fecha desc, m.secuencia desc limit 1;
  end if;
  return privado.registrar_movimiento_stock_erp(p_producto, p_almacen, p_delta, p_tipo, p_referencia, v_costo, v_origen);
end $$;

revoke all on function privado.tipo_sunat_stock_erp(text, numeric),
  privado.valorizar_stock_erp(numeric, numeric, numeric, numeric, numeric),
  privado.registrar_movimiento_stock_erp(text, text, numeric, text, uuid, numeric, uuid),
  privado.mover_stock_erp(text, text, numeric, text, uuid)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 20261207010100_saldo_inicial_stock.sql
-- ---------------------------------------------------------------------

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

-- ---------------------------------------------------------------------
-- 20261207010200_costo_lineas_venta.sql
-- ---------------------------------------------------------------------

-- PT-01.3 · Compras, ventas y devoluciones con costo.
--   · La recepción de compra entra al costo de su línea (02) y la devolución o anulación de una venta
--     reingresa al costo con que salió (05): lo resuelve privado.mover_stock_erp desde PT-01.1, sin
--     cambiar las funciones de compra, venta ni devolución.
--   · La venta de mostrador y la de taller salen al promedio vigente (01) y cada línea guarda el costo
--     con que salió en public.costos_venta_erp (una fila por línea de venta). Va en una tabla aparte
--     porque vendedor y caja leen las líneas de venta y no deben ver costos; solo administración la lee.
--   · El kardex exige costo y saldo en todo movimiento.

alter table public.movimientos_stock_erp
  alter column tipo_sunat set not null,
  alter column costo_unitario set not null,
  alter column costo_total set not null,
  alter column saldo_cantidad set not null,
  alter column costo_promedio set not null,
  alter column saldo_valor set not null;

create table public.costos_venta_erp (
  id uuid primary key references public.ventas_taller_items(id),
  venta_id uuid not null references public.ventas_taller(id),
  costo_unitario numeric(14,6) check (costo_unitario >= 0),
  costo_total numeric(12,2) check (costo_total >= 0),
  actualizado timestamptz not null default now(),
  check ((costo_unitario is null) = (costo_total is null))
);
create index costos_venta_erp_venta_idx on public.costos_venta_erp (venta_id);

alter table public.costos_venta_erp enable row level security;
revoke all on public.costos_venta_erp from public, anon, authenticated, service_role;
grant select on public.costos_venta_erp to authenticated;
create policy costos_venta_erp_lectura on public.costos_venta_erp for select to authenticated
  using ((select privado.rol_sistema()) = 'admin');
create trigger auditoria_costos_venta_erp after insert or update on public.costos_venta_erp
  for each row execute function privado.registrar_auditoria();

-- Costo unitario con que salió un repuesto en una venta: lo que registró el kardex (código 01).
create function privado.costo_salida_venta_erp(p_venta uuid, p_producto text, p_almacen text)
returns numeric language sql stable set search_path = '' as $$
  select case when sum(-m.variacion) > 0 then round(sum(m.costo_total) / sum(-m.variacion), 6) end
  from public.movimientos_stock_erp m
  where m.tipo = 'venta' and m.referencia = p_venta and m.producto_id = p_producto and m.almacen = p_almacen;
$$;

-- Al registrar una línea: los servicios y líneas libres cuestan 0 (hasta PT-22); un repuesto toma el
-- costo de su salida si el kardex ya la registró (venta de mostrador), o queda pendiente hasta que
-- salga (venta de taller, que registra las líneas antes de mover el stock).
create function privado.costear_linea_venta_erp() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_costo numeric;
begin
  if new.producto_id is null then
    v_costo := 0;
  else
    v_costo := privado.costo_salida_venta_erp(new.venta_id, new.producto_id, new.almacen);
  end if;
  insert into public.costos_venta_erp (id, venta_id, costo_unitario, costo_total)
  values (new.id, new.venta_id, v_costo, round(new.cantidad * v_costo, 2));
  return null;
end $$;

create trigger costear_linea_venta_erp after insert on public.ventas_taller_items
  for each row execute function privado.costear_linea_venta_erp();

-- Cada salida por venta actualiza el costo de las líneas de ese repuesto y almacén.
create function privado.costear_venta_desde_kardex_erp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.costos_venta_erp c set costo_unitario = x.costo,
    costo_total = round(i.cantidad * x.costo, 2), actualizado = now()
  from public.ventas_taller_items i
  cross join lateral (select privado.costo_salida_venta_erp(i.venta_id, i.producto_id, i.almacen) as costo) x
  where c.id = i.id and i.venta_id = new.referencia and i.producto_id = new.producto_id
    and i.almacen = new.almacen and x.costo is not null
    and (c.costo_unitario is distinct from x.costo or c.costo_total is distinct from round(i.cantidad * x.costo, 2));
  return null;
end $$;

create trigger costear_venta_desde_kardex_erp after insert on public.movimientos_stock_erp
  for each row when (new.tipo = 'venta') execute function privado.costear_venta_desde_kardex_erp();

-- Ventas anteriores: el costo de sus salidas ya valorizadas en el kardex.
insert into public.costos_venta_erp (id, venta_id, costo_unitario, costo_total)
select i.id, i.venta_id, x.costo, round(i.cantidad * x.costo, 2)
from public.ventas_taller_items i
cross join lateral (
  select case when i.producto_id is null then 0
    else privado.costo_salida_venta_erp(i.venta_id, i.producto_id, i.almacen) end as costo
) x;

-- El diagnóstico cuenta también las líneas de venta con repuesto sin costo.
create or replace function public.diagnostico_inventario_erp() returns jsonb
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
      'lineas_venta_sin_costo', (select count(*) from public.costos_venta_erp c
        join public.ventas_taller v on v.id = c.venta_id
        where c.costo_unitario is null and v.anulada is null),
      'productos_sin_costo', (select count(*) from sin_costo),
      'productos_sin_costo_muestra', coalesce((select jsonb_agg(jsonb_build_object('id', legacy_id, 'nombre', nombre)
        order by nombre) from (select * from sin_costo order by nombre limit 20) t), '[]'::jsonb),
      'saldo_inicial', (select count(*) from public.movimientos_stock_erp where tipo = 'saldo_inicial')
    )
  );
end $$;

revoke all on function privado.costo_salida_venta_erp(uuid, text, text), privado.costear_linea_venta_erp(),
  privado.costear_venta_desde_kardex_erp(), public.diagnostico_inventario_erp()
  from public, anon, authenticated, service_role;
grant execute on function public.diagnostico_inventario_erp() to authenticated;

-- ---------------------------------------------------------------------
-- 20261207010300_kardex_valorizado_consulta.sql
-- ---------------------------------------------------------------------

-- PT-01.4 · Kardex valorizado en pantalla: saldo inicial del periodo, movimientos con su documento de
-- origen y saldo final, en cantidad y en soles. Muestra costos: solo administración.

-- Documento de origen de un movimiento, con el tipo de comprobante de la Tabla 10 de SUNAT
-- (01 factura, 03 boleta, 00 otros). Las partes siguientes agregan transferencias y conteos.
create function privado.documento_movimiento_erp(p_tipo text, p_referencia uuid)
returns table(tipo_doc text, serie text, numero text, etiqueta text)
language plpgsql stable set search_path = '' as $$
declare
  v_compra public.compras_erp;
  v_venta public.ventas_taller;
  v_cpe public.cpe_ventas_erp;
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

create function public.kardex_valorizado_erp(p_producto text, p_almacen text, p_desde date, p_hasta date)
returns table(
  orden integer, fila text, id uuid, fecha timestamptz, tipo text, tipo_sunat text,
  documento_tipo text, documento_serie text, documento_numero text, documento text, referencia uuid,
  entrada numeric, salida numeric, costo_unitario numeric, costo_total numeric,
  saldo_cantidad numeric, costo_promedio numeric, saldo_valor numeric
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_desde timestamptz;
  v_hasta timestamptz;
  v_cantidad numeric := 0;
  v_promedio numeric := 0;
  v_valor numeric := 0;
  v_orden integer := 0;
  v_mov record;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_desde is null or p_hasta is null or not isfinite(p_desde) or not isfinite(p_hasta) then
    raise exception 'Indica la fecha inicial y final del periodo' using errcode = '22023';
  end if;
  if p_desde > p_hasta then
    raise exception 'La fecha inicial debe ser anterior o igual a la final' using errcode = '22023';
  end if;
  if p_hasta - p_desde > 3660 then
    raise exception 'El periodo no puede superar diez años' using errcode = '22023';
  end if;
  if not exists (select 1 from public.productos p where p.legacy_id = p_producto) then
    raise exception 'Elige un repuesto del catálogo' using errcode = '22023';
  end if;
  if coalesce(length(btrim(p_almacen)), 0) not between 1 and 150 then
    raise exception 'Elige un almacén' using errcode = '22023';
  end if;

  v_desde := p_desde::timestamp at time zone 'America/Lima';
  v_hasta := (p_hasta + 1)::timestamp at time zone 'America/Lima';

  select m.saldo_cantidad, m.costo_promedio, m.saldo_valor into v_cantidad, v_promedio, v_valor
  from public.movimientos_stock_erp m
  where m.producto_id = p_producto and m.almacen = p_almacen and m.fecha < v_desde
  order by m.fecha desc, m.secuencia desc limit 1;
  if not found then
    v_cantidad := 0; v_promedio := 0; v_valor := 0;
  end if;

  orden := v_orden; fila := 'inicial'; fecha := v_desde; saldo_cantidad := v_cantidad;
  costo_promedio := v_promedio; saldo_valor := v_valor;
  return next;

  for v_mov in
    select m.* from public.movimientos_stock_erp m
    where m.producto_id = p_producto and m.almacen = p_almacen and m.fecha >= v_desde and m.fecha < v_hasta
    order by m.fecha, m.secuencia
  loop
    v_orden := v_orden + 1;
    orden := v_orden; fila := 'movimiento'; id := v_mov.id; fecha := v_mov.fecha; tipo := v_mov.tipo;
    tipo_sunat := v_mov.tipo_sunat; referencia := v_mov.referencia;
    select d.tipo_doc, d.serie, d.numero, d.etiqueta into documento_tipo, documento_serie, documento_numero, documento
    from privado.documento_movimiento_erp(v_mov.tipo, v_mov.referencia) d;
    entrada := case when v_mov.variacion > 0 then v_mov.variacion end;
    salida := case when v_mov.variacion < 0 then -v_mov.variacion end;
    costo_unitario := v_mov.costo_unitario; costo_total := v_mov.costo_total;
    saldo_cantidad := v_mov.saldo_cantidad; costo_promedio := v_mov.costo_promedio; saldo_valor := v_mov.saldo_valor;
    v_cantidad := v_mov.saldo_cantidad; v_promedio := v_mov.costo_promedio; v_valor := v_mov.saldo_valor;
    return next;
  end loop;

  orden := v_orden + 1; fila := 'final'; id := null; fecha := v_hasta; tipo := null; tipo_sunat := null;
  documento_tipo := null; documento_serie := null; documento_numero := null; documento := null; referencia := null;
  entrada := null; salida := null; costo_unitario := null; costo_total := null;
  saldo_cantidad := v_cantidad; costo_promedio := v_promedio; saldo_valor := v_valor;
  return next;
end $$;

revoke all on function privado.documento_movimiento_erp(text, uuid),
  public.kardex_valorizado_erp(text, text, date, date)
  from public, anon, authenticated, service_role;
grant execute on function public.kardex_valorizado_erp(text, text, date, date) to authenticated;

-- ---------------------------------------------------------------------
-- 20261207010400_kardex_fecha_anterior.sql
-- ---------------------------------------------------------------------

-- PT-01.5 · Movimientos con fecha anterior.
-- Un movimiento registrado con fecha anterior al último del mismo repuesto y almacén se ubica en su
-- fecha y se recalculan en orden los saldos, promedios y costos posteriores (también el costo de las
-- líneas de venta afectadas). Cada cambio queda en auditoría con el motivo. Solo administración.

-- Mueve a p_fecha los movimientos de un documento y recalcula el kardex desde ahí.
-- Devuelve cuántos movimientos posteriores cambiaron de costo o saldo.
create function privado.fechar_movimientos_erp(
  p_tipo text, p_referencia uuid, p_fecha timestamptz, p_motivo text
) returns integer language plpgsql set search_path = '' as $$
declare
  v_mov public.movimientos_stock_erp;
  v_par record;
  v_cambio record;
  v_ids uuid[] := '{}';
  v_total integer := 0;
begin
  perform pg_advisory_xact_lock_shared(202611300002);
  for v_par in
    select m.producto_id, m.almacen, min(m.fecha) as desde from public.movimientos_stock_erp m
    where m.tipo = p_tipo and m.referencia = p_referencia
    group by m.producto_id, m.almacen order by m.producto_id collate "C", m.almacen collate "C"
  loop
    perform 1 from public.saldos_stock_erp s
    where s.producto_id = v_par.producto_id and s.almacen = v_par.almacen for update;
  end loop;

  for v_mov in select * from public.movimientos_stock_erp m
    where m.tipo = p_tipo and m.referencia = p_referencia and m.fecha <> p_fecha for update
  loop
    update public.movimientos_stock_erp set fecha = p_fecha where id = v_mov.id;
    insert into public.auditoria (actor_id, tabla, registro_id, operacion, antes, despues)
    values (auth.uid(), 'movimientos_stock_erp', v_mov.id, 'FECHA',
      jsonb_build_object('fecha', v_mov.fecha),
      jsonb_build_object('fecha', p_fecha, 'motivo', p_motivo));
  end loop;

  for v_par in
    select m.producto_id, m.almacen from public.movimientos_stock_erp m
    where m.tipo = p_tipo and m.referencia = p_referencia
    group by m.producto_id, m.almacen order by m.producto_id collate "C", m.almacen collate "C"
  loop
    for v_cambio in
      select * from privado.recalcular_kardex_erp(v_par.producto_id, v_par.almacen, p_fecha, true)
    loop
      insert into public.auditoria (actor_id, tabla, registro_id, operacion, antes, despues)
      values (auth.uid(), 'movimientos_stock_erp', v_cambio.id, 'RECALCULO', v_cambio.antes,
        v_cambio.despues || jsonb_build_object('motivo', p_motivo, 'documento', p_referencia));
      v_ids := v_ids || v_cambio.id;
      v_total := v_total + 1;
    end loop;
  end loop;

  -- Las ventas posteriores salieron a otro promedio: su costo se actualiza (auditado por trigger).
  update public.costos_venta_erp c set costo_unitario = x.costo,
    costo_total = round(i.cantidad * x.costo, 2), actualizado = now()
  from public.movimientos_stock_erp m
  join public.ventas_taller_items i on i.venta_id = m.referencia and i.producto_id = m.producto_id
    and i.almacen = m.almacen
  cross join lateral (select privado.costo_salida_venta_erp(i.venta_id, i.producto_id, i.almacen) as costo) x
  where m.id = any(v_ids) and m.tipo = 'venta' and c.id = i.id and x.costo is not null
    and (c.costo_unitario is distinct from x.costo or c.costo_total is distinct from round(i.cantidad * x.costo, 2));
  return v_total;
end $$;

-- Recepción de una compra con la fecha real de ingreso, anterior a hoy.
create function public.recibir_compra_con_fecha_erp(
  p_compra uuid, p_referencia text, p_vence date, p_fecha date, p_motivo text
) returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_compra public.compras_erp;
  v_hoy date := (now() at time zone 'America/Lima')::date;
  v_fecha timestamptz;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_cambios integer;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_fecha is null or not isfinite(p_fecha) or p_fecha >= v_hoy then
    raise exception 'La fecha de recepción debe ser anterior a hoy' using errcode = '22023';
  end if;
  if p_fecha < v_hoy - 366 then
    raise exception 'La fecha de recepción no puede tener más de un año' using errcode = '22023';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe por qué se registra con fecha anterior' using errcode = '22023';
  end if;
  v_fecha := (p_fecha + time '12:00') at time zone 'America/Lima';

  select * into v_compra from public.compras_erp where id = p_compra for update;
  if not found then
    raise exception 'Orden no encontrada' using errcode = '22023';
  end if;
  if v_compra.recibida_en is not null and v_compra.recibida_en <> v_fecha then
    raise exception 'La orden ya se recibió' using errcode = '22023';
  end if;
  perform public.recibir_compra_erp(p_compra, p_referencia, p_vence);
  update public.compras_erp set recibida_en = v_fecha where id = p_compra and recibida_en <> v_fecha;
  v_cambios := privado.fechar_movimientos_erp('compra', p_compra, v_fecha, v_motivo);
  return v_cambios;
end $$;

revoke all on function privado.fechar_movimientos_erp(text, uuid, timestamptz, text),
  public.recibir_compra_con_fecha_erp(uuid, text, date, date, text)
  from public, anon, authenticated, service_role;
grant execute on function public.recibir_compra_con_fecha_erp(uuid, text, date, date, text) to authenticated;

-- ---------------------------------------------------------------------
-- 20261207010500_inventario_producto.sql
-- ---------------------------------------------------------------------

-- PT-02.1 · Datos de inventario del producto: unidad SUNAT (catálogo 03), stock mínimo y máximo,
-- ubicación en almacén y si admite stock negativo (por defecto no).

create function privado.unidad_sunat_valida(p_unidad text) returns boolean
language sql immutable set search_path = '' as $$
  select p_unidad = any(array['NIU','ZZ','GLL','LTR','MLT','KGM','GRM','MTR','CMT','MTK','MTQ',
    'BX','PK','SET','KT','PR','DZN'])
$$;

alter table public.productos
  add column unidad_sunat text check (unidad_sunat is null or unidad_sunat = any(array['NIU','ZZ','GLL','LTR',
    'MLT','KGM','GRM','MTR','CMT','MTK','MTQ','BX','PK','SET','KT','PR','DZN'])),
  add column stock_minimo numeric(14,4) check (stock_minimo >= 0),
  add column stock_maximo numeric(14,4) check (stock_maximo >= 0),
  add column ubicacion text check (length(ubicacion) <= 60),
  -- Admite null: el importador del sistema anterior completa con null las columnas que no trae (= no).
  add column permite_negativo boolean default false,
  add constraint productos_stock_minimo_maximo check (
    stock_minimo is null or stock_maximo is null or stock_minimo <= stock_maximo
  );

-- Unidad SUNAT inicial a partir de la unidad libre importada.
update public.productos set unidad_sunat = case
  when tipo = 'servicio' then 'ZZ'
  when upper(btrim(unidad)) in ('GL', 'GLN', 'GAL', 'GALON', 'GALÓN') then 'GLL'
  when upper(btrim(unidad)) in ('L', 'LT', 'LTS', 'LTR', 'LITRO', 'LITROS') then 'LTR'
  when upper(btrim(unidad)) in ('ML', 'MLT') then 'MLT'
  when upper(btrim(unidad)) in ('KG', 'KGS', 'KGM', 'KILO', 'KILOS') then 'KGM'
  when upper(btrim(unidad)) in ('G', 'GR', 'GRM', 'GRAMO', 'GRAMOS') then 'GRM'
  when upper(btrim(unidad)) in ('M', 'MT', 'MTS', 'MTR', 'METRO', 'METROS') then 'MTR'
  when upper(btrim(unidad)) in ('JGO', 'JUEGO', 'SET', 'KIT') then 'SET'
  when upper(btrim(unidad)) in ('PAR', 'PR') then 'PR'
  when upper(btrim(unidad)) in ('CJ', 'CAJA', 'BX') then 'BX'
  else 'NIU'
end;

drop function public.listar_productos_erp(text, text, int, int);
create function public.listar_productos_erp(p_tipo text, p_termino text, p_limite int, p_desde int)
returns table (
  id text, nombre text, categoria text, marca text, descripcion text, unidad text, tipo text,
  activo boolean, costo numeric, precio_minorista numeric, sku text, codigo_barras text, total bigint,
  unidad_sunat text, stock_minimo numeric, stock_maximo numeric, ubicacion text, permite_negativo boolean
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
      count(*) over (), p.unidad_sunat, p.stock_minimo, p.stock_maximo, p.ubicacion, coalesce(p.permite_negativo, false)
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

-- Guardado completo del maestro: los datos generales (función existente) y los de inventario.
create function public.guardar_producto_erp(
  p_id text, p_tipo text, p_nombre text, p_categoria text, p_marca text, p_descripcion text,
  p_unidad text, p_sku text, p_codigo_barras text, p_costo numeric, p_precio numeric, p_activo boolean,
  p_unidad_sunat text, p_stock_minimo numeric, p_stock_maximo numeric, p_ubicacion text,
  p_permite_negativo boolean
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_antes public.productos;
  v_despues public.productos;
  v_unidad text := upper(nullif(btrim(p_unidad_sunat), ''));
  v_ubicacion text := nullif(btrim(p_ubicacion), '');
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if v_unidad is null or not privado.unidad_sunat_valida(v_unidad) then
    raise exception 'Elige una unidad de medida SUNAT del catálogo' using errcode = '22023';
  end if;
  if (p_stock_minimo is not null and (p_stock_minimo < 0 or p_stock_minimo > 9999999999 or scale(p_stock_minimo) > 4))
     or (p_stock_maximo is not null and (p_stock_maximo < 0 or p_stock_maximo > 9999999999 or scale(p_stock_maximo) > 4)) then
    raise exception 'El stock mínimo y máximo deben ser cantidades positivas' using errcode = '22023';
  end if;
  if p_stock_minimo > p_stock_maximo then
    raise exception 'El stock mínimo no puede ser mayor que el máximo' using errcode = '22023';
  end if;
  if length(v_ubicacion) > 60 then
    raise exception 'La ubicación admite hasta 60 caracteres' using errcode = '22023';
  end if;
  if p_tipo = 'servicio' and (p_stock_minimo is not null or p_stock_maximo is not null
    or v_ubicacion is not null or coalesce(p_permite_negativo, false)) then
    raise exception 'Un servicio no lleva stock ni ubicación' using errcode = '22023';
  end if;

  perform public.guardar_producto_erp(p_id, p_tipo, p_nombre, p_categoria, p_marca, p_descripcion,
    p_unidad, p_sku, p_codigo_barras, p_costo, p_precio, p_activo);

  select * into strict v_antes from public.productos where legacy_id = p_id for update;
  update public.productos set unidad_sunat = v_unidad, stock_minimo = p_stock_minimo,
    stock_maximo = p_stock_maximo, ubicacion = v_ubicacion,
    permite_negativo = coalesce(p_permite_negativo, false)
  where legacy_id = p_id returning * into v_despues;
  if to_jsonb(v_antes) is distinct from to_jsonb(v_despues) then
    -- Un alta queda en una sola fila de auditoría, con sus datos de inventario.
    update public.auditoria a set despues = to_jsonb(v_despues)
    where a.tabla = 'productos' and a.registro_id = md5(p_id)::uuid and a.operacion = 'INSERT'
      and a.fecha = now();
    if found then return p_id; end if;
    insert into public.auditoria(actor_id, tabla, registro_id, operacion, antes, despues)
    values (auth.uid(), 'productos', md5(p_id)::uuid, 'UPDATE', to_jsonb(v_antes), to_jsonb(v_despues));
  end if;
  return p_id;
end $$;

revoke all on function privado.unidad_sunat_valida(text),
  public.listar_productos_erp(text, text, int, int),
  public.guardar_producto_erp(text, text, text, text, text, text, text, text, text, numeric, numeric, boolean,
    text, numeric, numeric, text, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.listar_productos_erp(text, text, int, int),
  public.guardar_producto_erp(text, text, text, text, text, text, text, text, text, numeric, numeric, boolean,
    text, numeric, numeric, text, boolean)
  to authenticated;

-- ---------------------------------------------------------------------
-- 20261207010600_stock_critico.sql
-- ---------------------------------------------------------------------

-- PT-02.4 · Alertas de stock mínimo: productos con disponible ≤ mínimo y la compra sugerida
-- (máximo − disponible; sin máximo, hasta el mínimo). Disponible = saldo físico del kardex en todos
-- los almacenes (las reservas llegan con PT-04). Sugiere el almacén con más saldo del repuesto.
create function public.stock_critico_erp()
returns table(
  producto_id text, nombre text, unidad text, ubicacion text, disponible numeric,
  stock_minimo numeric, stock_maximo numeric, sugerido numeric, almacen text, costo_referencia numeric
)
language sql stable security definer set search_path = '' as $$
  with saldos as (
    select s.producto_id, sum(s.cantidad) as disponible from public.saldos_stock_erp s group by s.producto_id
  )
  select p.legacy_id, p.nombre, p.unidad, p.ubicacion, coalesce(s.disponible, 0), p.stock_minimo, p.stock_maximo,
    greatest(coalesce(p.stock_maximo, p.stock_minimo) - coalesce(s.disponible, 0), 0),
    coalesce((select x.almacen from public.saldos_stock_erp x where x.producto_id = p.legacy_id
      order by x.cantidad desc, x.almacen limit 1), (select a.id from privado.almacenes_stock_erp() a order by a.id limit 1)),
    -- El costo de referencia solo lo ve administración (para precargar la orden de compra).
    case when (select privado.rol_sistema()) = 'admin' then coalesce(
      round((select max(x.costo_promedio) filter (where x.cantidad > 0) from public.saldos_stock_erp x
        where x.producto_id = p.legacy_id), 2),
      round(p.costo, 2)) end
  from public.productos p
  left join saldos s on s.producto_id = p.legacy_id
  where (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
    and p.activo and p.tipo = 'almacenable' and p.stock_minimo is not null
    and coalesce(s.disponible, 0) <= p.stock_minimo
  order by (coalesce(s.disponible, 0) - p.stock_minimo), p.nombre, p.legacy_id
  limit 500;
$$;

revoke all on function public.stock_critico_erp() from public, anon, authenticated, service_role;
grant execute on function public.stock_critico_erp() to authenticated;

-- ---------------------------------------------------------------------
-- 20261207010700_almacenes.sql
-- ---------------------------------------------------------------------

-- PT-02.2 · Almacenes administrables: alta, edición y desactivación (solo admin), con sede y
-- responsable. El código del almacén es el que guardan los movimientos y no cambia.

create table public.almacenes (
  id uuid primary key,
  codigo text not null unique check (codigo ~ '^[A-Za-z0-9._-]{1,40}$'),
  nombre text not null check (length(btrim(nombre)) between 2 and 80),
  sede_id uuid references public.sedes(id),
  responsable_id uuid references public.perfiles(id),
  activo boolean not null default true,
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now()
);

alter table public.almacenes enable row level security;
revoke all on public.almacenes from public, anon, authenticated, service_role;
grant select on public.almacenes to authenticated;
create policy almacenes_lectura on public.almacenes for select to authenticated
  using ((select privado.rol_sistema()) in ('admin', 'vendedor', 'caja'));
create trigger auditoria_almacenes after insert or update on public.almacenes
  for each row execute function privado.registrar_auditoria();

-- Los almacenes que ya existen: los importados y los que tienen movimientos; si no hay ninguno,
-- el principal (como hacía almacenes_stock_erp).
insert into public.almacenes (id, codigo, nombre)
select gen_random_uuid(), a.id, case when a.id = 'principal' then 'Principal' else a.id end
from (
  select almacen_legacy_id as id from public.existencias where length(btrim(almacen_legacy_id)) > 0
  union select almacen from public.saldos_stock_erp
  union select almacen from public.movimientos_stock_erp
) a
where a.id ~ '^[A-Za-z0-9._-]{1,40}$';
insert into public.almacenes (id, codigo, nombre)
select gen_random_uuid(), 'principal', 'Principal' where not exists (select 1 from public.almacenes);

-- Desde aquí los almacenes operativos son los activos de la tabla.
create or replace function privado.almacenes_stock_erp() returns table(id text)
language sql stable set search_path = '' as $$
  select a.codigo from public.almacenes a where a.activo;
$$;

-- Una importación que trae un almacén nuevo lo da de alta con su código.
create function privado.asegurar_almacen_existencias() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.almacen_legacy_id ~ '^[A-Za-z0-9._-]{1,40}$' then
    insert into public.almacenes (id, codigo, nombre)
    values (gen_random_uuid(), new.almacen_legacy_id, new.almacen_legacy_id)
    on conflict (codigo) do nothing;
  end if;
  return new;
end $$;
create trigger asegurar_almacen_existencias before insert or update on public.existencias
  for each row execute function privado.asegurar_almacen_existencias();

create function privado.validar_almacen_erp(p_nombre text, p_sede uuid, p_responsable uuid) returns void
language plpgsql stable set search_path = '' as $$
begin
  if coalesce(length(btrim(p_nombre)), 0) not between 2 and 80 then
    raise exception 'El nombre del almacén debe tener entre 2 y 80 caracteres' using errcode = '22023';
  end if;
  if p_sede is not null and not exists (select 1 from public.sedes s where s.id = p_sede and s.activo) then
    raise exception 'Elige una sede activa' using errcode = '22023';
  end if;
  if p_responsable is not null and not exists (
    select 1 from public.perfiles p where p.id = p_responsable and p.activo
  ) then
    raise exception 'Elige un responsable activo' using errcode = '22023';
  end if;
end $$;

create function public.crear_almacen_erp(
  p_id uuid, p_codigo text, p_nombre text, p_sede uuid, p_responsable uuid
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_codigo text := upper(btrim(coalesce(p_codigo, '')));
  v_existente public.almacenes;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or v_codigo !~ '^[A-Z0-9._-]{1,40}$' then
    raise exception 'El código del almacén admite de 1 a 40 letras, números, punto, guion o guion bajo'
      using errcode = '22023';
  end if;
  perform privado.validar_almacen_erp(p_nombre, p_sede, p_responsable);
  select * into v_existente from public.almacenes where id = p_id;
  if found then
    if v_existente.codigo = v_codigo then return p_id; end if;
    raise exception 'La solicitud ya se usó para otro almacén' using errcode = '22023';
  end if;
  if exists (select 1 from public.almacenes a where lower(a.codigo) = lower(v_codigo)) then
    raise exception 'Ya existe un almacén con el código %', v_codigo using errcode = '22023';
  end if;
  insert into public.almacenes (id, codigo, nombre, sede_id, responsable_id)
  values (p_id, v_codigo, btrim(p_nombre), p_sede, p_responsable);
  return p_id;
end $$;

create function public.editar_almacen_erp(
  p_id uuid, p_nombre text, p_sede uuid, p_responsable uuid
) returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  perform privado.validar_almacen_erp(p_nombre, p_sede, p_responsable);
  update public.almacenes set nombre = btrim(p_nombre), sede_id = p_sede, responsable_id = p_responsable,
    actualizado = now()
  where id = p_id and (nombre, sede_id, responsable_id) is distinct from (btrim(p_nombre), p_sede, p_responsable);
  if not found and not exists (select 1 from public.almacenes where id = p_id) then
    raise exception 'Almacén no encontrado' using errcode = '22023';
  end if;
  return p_id;
end $$;

-- Un almacén con stock no se desactiva: primero se transfiere o ajusta su saldo.
create function public.cambiar_estado_almacen_erp(p_id uuid, p_activo boolean) returns uuid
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
  if v_almacen.activo = p_activo then return p_id; end if;
  if not p_activo then
    perform pg_advisory_xact_lock(202611300002);
    if exists (select 1 from public.saldos_stock_erp s where s.almacen = v_almacen.codigo and s.cantidad <> 0) then
      raise exception 'El almacén % tiene stock: transfiérelo o ajústalo antes de desactivarlo', v_almacen.nombre
        using errcode = '22023';
    end if;
    if (select count(*) from public.almacenes a where a.activo) <= 1 then
      raise exception 'Debe quedar al menos un almacén activo' using errcode = '22023';
    end if;
  end if;
  update public.almacenes set activo = p_activo, actualizado = now() where id = p_id;
  return p_id;
end $$;

-- Listado para la administración de almacenes, con su saldo.
create function public.listar_almacenes_erp()
returns table(id uuid, codigo text, nombre text, sede_id uuid, sede text, responsable_id uuid,
  responsable text, activo boolean, productos bigint, unidades numeric)
language sql stable security definer set search_path = '' as $$
  select a.id, a.codigo, a.nombre, a.sede_id, s.nombre, a.responsable_id, p.nombre, a.activo,
    (select count(*) from public.saldos_stock_erp x where x.almacen = a.codigo and x.cantidad <> 0),
    coalesce((select sum(x.cantidad) from public.saldos_stock_erp x where x.almacen = a.codigo), 0)
  from public.almacenes a
  left join public.sedes s on s.id = a.sede_id
  left join public.perfiles p on p.id = a.responsable_id
  where (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
  order by a.activo desc, a.nombre, a.codigo;
$$;

revoke all on function privado.asegurar_almacen_existencias(),
  privado.validar_almacen_erp(text, uuid, uuid),
  public.crear_almacen_erp(uuid, text, text, uuid, uuid), public.editar_almacen_erp(uuid, text, uuid, uuid),
  public.cambiar_estado_almacen_erp(uuid, boolean), public.listar_almacenes_erp()
  from public, anon, authenticated, service_role;
grant execute on function public.crear_almacen_erp(uuid, text, text, uuid, uuid),
  public.editar_almacen_erp(uuid, text, uuid, uuid), public.cambiar_estado_almacen_erp(uuid, boolean),
  public.listar_almacenes_erp()
  to authenticated;

-- ---------------------------------------------------------------------
-- 20261207010800_sin_stock_negativo.sql
-- ---------------------------------------------------------------------

-- PT-02.3 · Sin stock negativo: una salida que deja el saldo en negativo se rechaza con el
-- repuesto, el almacén y el saldo disponible, salvo los productos marcados con permite_negativo.

create or replace function privado.permite_negativo_erp(p_producto text) returns boolean
language sql stable set search_path = '' as $$
  select coalesce((select p.permite_negativo from public.productos p where p.legacy_id = p_producto), false)
$$;

-- Núcleo del kardex (PT-01.2) con el mensaje de stock insuficiente detallado.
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

-- ---------------------------------------------------------------------
-- 20261207010900_costo_por_venta.sql
-- ---------------------------------------------------------------------

-- PT-07.1 · Costo por venta: cada línea guarda su costo (costos_venta_erp, PT-01.3) y la venta suma
-- el suyo. Usa los permisos de quien consulta: solo administración ve costos.
create view public.costo_ventas_erp with (security_invoker = true) as
select v.id as venta_id, v.numero, v.registrada, v.anulada, v.subtotal as venta_neta,
  coalesce(sum(c.costo_total), 0)::numeric(12,2) as costo_total,
  (v.subtotal - coalesce(sum(c.costo_total), 0))::numeric(12,2) as utilidad_bruta,
  count(*) filter (where c.id is not null and c.costo_unitario is null) = 0 as costo_completo
from public.ventas_taller v
join public.costos_venta_erp c on c.venta_id = v.id
group by v.id;

revoke all on public.costo_ventas_erp from public, anon, authenticated, service_role;
grant select on public.costo_ventas_erp to authenticated;

-- ---------------------------------------------------------------------
-- 20261207011000_utilidad_bruta.sql
-- ---------------------------------------------------------------------

-- PT-07.2 · Utilidad bruta por mes: ventas netas (sin IGV) − costo de ventas (costo de salida de
-- los repuestos, PT-01.3). Los servicios sin repuestos cuestan 0 hasta PT-22. Mismo periodo y vistas
-- que dashboard_erp (año en curso: últimos 12 meses; vista RUC: solo ventas aceptadas por SUNAT sin
-- nota de crédito). Va en una función propia para no reescribir dashboard_erp. Solo administración.
create function public.utilidad_bruta_erp(p_vista text, p_anio integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_ahora timestamp := now() at time zone 'America/Lima';
  v_actual integer := extract(year from v_ahora)::integer;
  v_mes_final timestamp;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_vista, '') not in ('demo', 'ruc') or p_anio is null or p_anio not between 2000 and v_actual then
    raise exception 'Vista o año inválido' using errcode = '22023';
  end if;
  v_mes_final := case when p_anio = v_actual then date_trunc('month', v_ahora)
    else make_timestamp(p_anio, 12, 1, 0, 0, 0) end;

  return (
    with ventas as (
      select v.id, v.subtotal, v.registrada
      from public.ventas_taller v
      where v.anulada is null and (p_vista = 'demo' or (
        exists (select 1 from public.cpe_ventas_erp c
          where c.venta_id = v.id and c.ambiente = 'produccion' and c.estado = 'aceptado')
        and not exists (select 1 from public.notas_credito_erp n
          where n.venta_id = v.id and n.ambiente = 'produccion' and n.estado = 'aceptado')))
    ),
    meses as (
      select generate_series(v_mes_final - interval '11 months', v_mes_final, interval '1 month') as mes
    ),
    serie as (
      select to_char(m.mes, 'YYYY-MM') as mes,
        coalesce(sum(v.subtotal), 0) as ventas_netas,
        coalesce(sum((select sum(c.costo_total) from public.costos_venta_erp c where c.venta_id = v.id)), 0) as costo_ventas,
        coalesce(sum((select count(*) from public.costos_venta_erp c
          where c.venta_id = v.id and c.costo_unitario is null)), 0) as lineas_sin_costo
      from meses m
      left join ventas v on v.registrada >= m.mes at time zone 'America/Lima'
        and v.registrada < (m.mes + interval '1 month') at time zone 'America/Lima'
      group by m.mes
    )
    select jsonb_build_object(
      'vista', p_vista,
      'anio', p_anio,
      'meses', coalesce((select jsonb_agg(jsonb_build_object(
        'mes', mes, 'ventas_netas', ventas_netas, 'costo_ventas', costo_ventas,
        'utilidad_bruta', ventas_netas - costo_ventas,
        'margen', case when ventas_netas > 0 then round((ventas_netas - costo_ventas) * 100 / ventas_netas, 1) end,
        'lineas_sin_costo', lineas_sin_costo) order by mes) from serie), '[]'::jsonb)
    )
  );
end $$;

revoke all on function public.utilidad_bruta_erp(text, integer) from public, anon, authenticated, service_role;
grant execute on function public.utilidad_bruta_erp(text, integer) to authenticated;

-- ---------------------------------------------------------------------
-- 20261207011100_inventario_valorizado.sql
-- ---------------------------------------------------------------------

-- PT-07.4 · Inventario valorizado a una fecha: cantidad, costo promedio y valor por producto y
-- almacén, tomados del último movimiento del kardex hasta el fin de ese día (hora de Lima).
-- Muestra costos: solo administración.

create function privado.inventario_valorizado_erp(p_fecha date)
returns table(producto_id text, almacen text, cantidad numeric, costo_promedio numeric, valor numeric)
language sql stable set search_path = '' as $$
  select distinct on (m.producto_id, m.almacen) m.producto_id, m.almacen, m.saldo_cantidad,
    m.costo_promedio, m.saldo_valor
  from public.movimientos_stock_erp m
  where m.fecha < (p_fecha + 1)::timestamp at time zone 'America/Lima'
  order by m.producto_id, m.almacen, m.fecha desc, m.secuencia desc;
$$;

create function public.inventario_valorizado_erp(p_fecha date)
returns table(producto_id text, nombre text, unidad text, unidad_sunat text, almacen text,
  cantidad numeric, costo_promedio numeric, valor numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_fecha is null or not isfinite(p_fecha) or p_fecha > (now() at time zone 'America/Lima')::date then
    raise exception 'Elige una fecha que no sea futura' using errcode = '22023';
  end if;
  return query
    select i.producto_id, p.nombre, p.unidad, p.unidad_sunat, i.almacen, i.cantidad, i.costo_promedio, i.valor
    from privado.inventario_valorizado_erp(p_fecha) i
    join public.productos p on p.legacy_id = i.producto_id
    where i.cantidad <> 0 or i.valor <> 0
    order by p.nombre, i.producto_id, i.almacen;
end $$;

-- El diagnóstico compara el inventario valorizado de hoy con el saldo del kardex.
create or replace function public.diagnostico_inventario_erp() returns jsonb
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
    ),
    inventario as (
      select coalesce(sum(i.valor), 0) as valor
      from privado.inventario_valorizado_erp((now() at time zone 'America/Lima')::date) i
    )
    select jsonb_build_object(
      'stock_cuadra', not exists (select 1 from diferencias where movimientos <> saldo),
      'valor_cuadra', not exists (select 1 from diferencias where valor_movimientos <> valor_saldo),
      'inventario_cuadra', (select valor from inventario) = (select coalesce(sum(valor), 0) from public.saldos_stock_erp),
      'inventario_valor', (select valor from inventario),
      'movimientos_sin_costo', (select count(*) from public.movimientos_stock_erp where costo_unitario is null),
      'lineas_venta_sin_costo', (select count(*) from public.costos_venta_erp c
        join public.ventas_taller v on v.id = c.venta_id
        where c.costo_unitario is null and v.anulada is null),
      'productos_sin_costo', (select count(*) from sin_costo),
      'productos_sin_costo_muestra', coalesce((select jsonb_agg(jsonb_build_object('id', legacy_id, 'nombre', nombre)
        order by nombre) from (select * from sin_costo order by nombre limit 20) t), '[]'::jsonb),
      'saldo_inicial', (select count(*) from public.movimientos_stock_erp where tipo = 'saldo_inicial')
    )
  );
end $$;

revoke all on function privado.inventario_valorizado_erp(date), public.inventario_valorizado_erp(date),
  public.diagnostico_inventario_erp()
  from public, anon, authenticated, service_role;
grant execute on function public.inventario_valorizado_erp(date), public.diagnostico_inventario_erp()
  to authenticated;

-- ---------------------------------------------------------------------
-- 20261207011200_transferencias.sql
-- ---------------------------------------------------------------------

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

-- ---------------------------------------------------------------------
-- 20261207011300_conteo_fisico.sql
-- ---------------------------------------------------------------------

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

-- ---------------------------------------------------------------------
-- 20261207011400_aprobar_conteo.sql
-- ---------------------------------------------------------------------

-- PT-06.2 · Aprobación del conteo físico.
-- Solo el administrador aprueba un conteo cerrado. Cada diferencia (contado − teórico congelado)
-- genera un movimiento 28 «ajuste por diferencia de inventario» valorizado al promedio vigente,
-- con el número de conteo como documento. Lo vendido o comprado durante el conteo se respeta:
-- se suma solo la diferencia, no se reemplaza el saldo.

create function public.aprobar_conteo_erp(p_id uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_conteo public.conteos_erp;
  v_linea public.conteo_lineas_erp;
  v_ajustes integer := 0;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_conteo from public.conteos_erp where id = p_id for update;
  if not found then
    raise exception 'Conteo no encontrado' using errcode = '22023';
  end if;
  if v_conteo.estado = 'aprobado' then
    return (select count(*)::integer from public.movimientos_stock_erp m
      where m.tipo = 'conteo' and m.referencia = p_id);
  end if;
  if v_conteo.estado <> 'contado' then
    raise exception 'Cierra la captura del conteo antes de aprobarlo' using errcode = '22023';
  end if;
  if not exists (select 1 from privado.almacenes_stock_erp() a where a.id = v_conteo.almacen) then
    raise exception 'El almacén del conteo ya no está activo' using errcode = '22023';
  end if;
  for v_linea in select * from public.conteo_lineas_erp
    where conteo_id = p_id and contado is not null and contado <> teorico
    order by producto_id collate "C"
  loop
    perform privado.registrar_movimiento_stock_erp(v_linea.producto_id, v_conteo.almacen,
      v_linea.contado - v_linea.teorico, 'conteo', p_id, null, null);
    v_ajustes := v_ajustes + 1;
  end loop;
  update public.conteos_erp set estado = 'aprobado', aprobado = now(), aprobado_por = auth.uid()
  where id = p_id;
  return v_ajustes;
end $$;

-- El kardex muestra el conteo que originó cada ajuste (CI-n).
create or replace function privado.documento_movimiento_erp(p_tipo text, p_referencia uuid)
returns table(tipo_doc text, serie text, numero text, etiqueta text)
language plpgsql stable set search_path = '' as $$
declare
  v_compra public.compras_erp;
  v_venta public.ventas_taller;
  v_cpe public.cpe_ventas_erp;
  v_transferencia public.transferencias_erp;
  v_conteo public.conteos_erp;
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
  elsif p_tipo = 'conteo' then
    select * into v_conteo from public.conteos_erp c where c.id = p_referencia;
    if found then
      tipo_doc := '00'; serie := 'CI'; numero := v_conteo.numero::text;
      etiqueta := 'Conteo CI-' || v_conteo.numero;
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

revoke all on function public.aprobar_conteo_erp(uuid) from public, anon, authenticated, service_role;
grant execute on function public.aprobar_conteo_erp(uuid) to authenticated;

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
      ('20261207010000','kardex_valorizado'),
      ('20261207010100','saldo_inicial_stock'),
      ('20261207010200','costo_lineas_venta'),
      ('20261207010300','kardex_valorizado_consulta'),
      ('20261207010400','kardex_fecha_anterior'),
      ('20261207010500','inventario_producto'),
      ('20261207010600','stock_critico'),
      ('20261207010700','almacenes'),
      ('20261207010800','sin_stock_negativo'),
      ('20261207010900','costo_por_venta'),
      ('20261207011000','utilidad_bruta'),
      ('20261207011100','inventario_valorizado'),
      ('20261207011200','transferencias'),
      ('20261207011300','conteo_fisico'),
      ('20261207011400','aprobar_conteo');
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
