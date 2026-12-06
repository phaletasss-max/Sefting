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
