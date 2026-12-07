-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261207101100_devoluciones_proveedor.sql … 20261207101100_devoluciones_proveedor.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.recibir_compra_parcial_erp(uuid,uuid,jsonb,text,date)') is not null) then
    raise exception 'Falta una migración anterior (20261207101000_recepcion_parcial_compras). Aplica primero las migraciones previas.';
  end if;
  if to_regclass('public.devoluciones_proveedor_erp') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207101100_devoluciones_proveedor.sql
-- ---------------------------------------------------------------------

-- PT-08.3: devolución de una compra completamente recibida.
-- Crédito comercial al costo original de compra, con redondeo acumulado por línea.
-- Salida de inventario a promedio ponderado (criterio existente del kardex);
-- la diferencia se informa por separado. Validar con contador antes de producción.
-- No emite nota fiscal, no devuelve efectivo ni cruza créditos entre compras.
alter table public.compras_erp add column credito_devoluciones numeric(14,2) not null default 0
  check(credito_devoluciones>=0 and credito_devoluciones<=total);

create table public.devoluciones_proveedor_erp (
  id uuid primary key,
  numero bigint generated always as identity unique,
  compra_id uuid not null references public.compras_erp(id),
  proveedor_id uuid not null references public.proveedores_erp(id),
  referencia text not null check(length(referencia) between 1 and 100),
  motivo text not null check(length(motivo) between 3 and 240),
  solicitud jsonb not null,
  credito numeric(14,2) not null default 0 check(credito>=0),
  registrada timestamptz not null default now(),
  registrada_por uuid not null references public.perfiles(id),
  unique(proveedor_id,referencia)
);
create index devoluciones_proveedor_compra_idx on public.devoluciones_proveedor_erp(compra_id);
create table public.devoluciones_proveedor_lineas_erp (
  id uuid primary key default gen_random_uuid(),
  devolucion_id uuid not null references public.devoluciones_proveedor_erp(id),
  linea_id uuid not null references public.lineas_compra_erp(id),
  cantidad numeric(8,3) not null check(cantidad>0),
  credito numeric(14,2) not null check(credito>=0),
  movimiento_id uuid not null unique references public.movimientos_stock_erp(id),
  unique(devolucion_id,linea_id)
);
create index devoluciones_proveedor_linea_idx on public.devoluciones_proveedor_lineas_erp(linea_id);
alter table public.devoluciones_proveedor_erp enable row level security;
alter table public.devoluciones_proveedor_lineas_erp enable row level security;
revoke all on public.devoluciones_proveedor_erp,public.devoluciones_proveedor_lineas_erp from public,anon,authenticated,service_role;
grant select on public.devoluciones_proveedor_erp,public.devoluciones_proveedor_lineas_erp to authenticated;
create policy devoluciones_proveedor_lectura on public.devoluciones_proveedor_erp for select to authenticated
  using((select privado.rol_sistema())='admin');
create policy devoluciones_proveedor_lineas_lectura on public.devoluciones_proveedor_lineas_erp for select to authenticated
  using((select privado.rol_sistema())='admin');
create trigger auditoria_devoluciones_proveedor after insert or update on public.devoluciones_proveedor_erp
  for each row execute function privado.registrar_auditoria();
create trigger auditoria_devoluciones_proveedor_lineas after insert or update on public.devoluciones_proveedor_lineas_erp
  for each row execute function privado.registrar_auditoria();

alter table public.movimientos_stock_erp drop constraint movimientos_stock_erp_tipo_check,
  add constraint movimientos_stock_erp_tipo_check check(tipo in ('compra','venta','devolucion','ajuste','saldo_inicial','transferencia','conteo','merma','consumo','devolucion_proveedor'));
create or replace function privado.tipo_sunat_stock_erp(p_tipo text, p_delta numeric) returns text
language sql immutable set search_path = '' as $$
  select case p_tipo
    when 'saldo_inicial' then '16'
    when 'compra' then '02'
    when 'venta' then '01'
    when 'devolucion' then '05'
    when 'devolucion_proveedor' then '06'
    when 'transferencia' then '11'
    when 'merma' then '13'
    when 'conteo' then '28'
    when 'consumo' then case when p_delta < 0 then '10' else '20' end
    else '99'
  end;
$$;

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
      'transferencia', 'conteo', 'merma', 'consumo', 'devolucion_proveedor')
    or (p_tipo in ('venta', 'merma', 'devolucion_proveedor') and p_delta >= 0)
    or (p_tipo in ('compra', 'devolucion') and p_delta <= 0)
    or (p_costo is not null and (p_costo < 0 or p_costo > 99999999.999999)) then
    raise exception 'Movimiento de stock inválido' using errcode = '22023';
  end if;

  -- The legacy importer takes this same advisory lock in exclusive mode.
  perform pg_advisory_xact_lock_shared(202611300002);
  perform legacy_id from public.productos
  where legacy_id = p_producto
    and (p_tipo in ('devolucion', 'saldo_inicial', 'transferencia', 'merma', 'devolucion_proveedor')
      or (p_tipo = 'consumo' and p_delta > 0)
      or (activo and tipo = 'almacenable')) for no key update;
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
    and (p_tipo = 'devolucion_proveedor' or not privado.permite_negativo_erp(p_producto)) then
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

create or replace function privado.documento_movimiento_erp(p_tipo text, p_referencia uuid)
returns table(tipo_doc text, serie text, numero text, etiqueta text)
language plpgsql stable set search_path = '' as $$
declare
  v_compra public.compras_erp;
  v_dev public.devoluciones_proveedor_erp;
  v_venta public.ventas_taller;
  v_cpe public.cpe_ventas_erp;
  v_transferencia public.transferencias_erp;
  v_conteo public.conteos_erp;
  v_orden public.ordenes_trabajo;
begin
  if p_tipo = 'devolucion_proveedor' then
    select * into v_dev from public.devoluciones_proveedor_erp d where d.id=p_referencia;
    if found then
      select * into v_compra from public.compras_erp c where c.id=v_dev.compra_id;
      tipo_doc := '00'; serie := 'DP'; numero := v_dev.numero::text;
      etiqueta := 'Devolución a proveedor DP-' || v_dev.numero || ' · OC-' || v_compra.numero;
      return next; return;
    end if;
  elsif p_tipo = 'compra' then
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
  elsif p_tipo = 'consumo' then
    select * into v_orden from public.ordenes_trabajo o where o.id = p_referencia;
    if found then
      tipo_doc := '00'; serie := 'OT'; numero := v_orden.numero::text;
      etiqueta := 'Consumo ' || v_orden.codigo || coalesce(' · ' || v_orden.placa, '');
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

-- El importe original de la orden se conserva. El saldo a favor no es dinero cobrado.
create or replace view public.resumen_cxp_erp with (security_invoker=true) as
select c.id,c.numero,c.proveedor_nombre,c.total,c.recibida_en,c.referencia_proveedor,c.vence,
  coalesce(p.pagado,0) as pagado,
  greatest(c.total-c.credito_devoluciones-coalesce(p.pagado,0),0) as saldo,
  c.credito_devoluciones,
  greatest(coalesce(p.pagado,0)+c.credito_devoluciones-c.total,0) as saldo_favor
from public.compras_erp c
left join lateral (select sum(importe) as pagado from public.pagos_proveedor_erp where compra_id=c.id) p on true
where c.recibida_en is not null;

create or replace function public.pagar_compra_erp(p_id uuid, p_compra uuid, p_importe numeric, p_medio text, p_referencia text) returns uuid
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

  select v_compra.total - v_compra.credito_devoluciones - coalesce(sum(importe),0) into v_saldo
    from public.pagos_proveedor_erp where compra_id = p_compra;
  if p_importe > v_saldo then
    raise exception 'El pago excede el saldo' using errcode = '22023';
  end if;
  insert into public.pagos_proveedor_erp(id,compra_id,importe,medio,referencia,registrado_por)
  values(p_id,p_compra,p_importe,p_medio,v_referencia,auth.uid());
  return p_id;
end $$;

create function public.devolver_compra_erp(p_id uuid,p_compra uuid,p_lineas jsonb,p_referencia text,p_motivo text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  v_actor uuid:=auth.uid();
  v_compra public.compras_erp;
  v_previa public.devoluciones_proveedor_erp;
  v_ref text:=upper(btrim(coalesce(p_referencia,'')));
  v_motivo text:=btrim(coalesce(p_motivo,''));
  v_item jsonb;
  v_linea public.lineas_compra_erp;
  v_cantidad numeric;
  v_devuelta numeric;
  v_credito numeric;
  v_total numeric:=0;
  v_mov uuid;
  v_saldo numeric;
begin
  if v_actor is null or privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  if p_id is null or p_compra is null or jsonb_typeof(p_lineas) is distinct from 'array'
    or length(v_ref) not between 1 and 100 or length(v_motivo) not between 3 and 240 then
    raise exception 'Revisa referencia, motivo y líneas de devolución' using errcode='22023';
  end if;
  if jsonb_array_length(p_lineas) not between 1 and 20 then
    raise exception 'Selecciona entre 1 y 20 líneas' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('devolucion-proveedor:'||p_id::text,0));
  select * into v_compra from public.compras_erp where id=p_compra for update;
  if not found or v_compra.recibida_en is null or v_compra.anulada is not null then
    raise exception 'La orden debe estar recibida y vigente' using errcode='22023';
  end if;
  select * into v_previa from public.devoluciones_proveedor_erp where id=p_id;
  if found then
    if v_previa.compra_id is distinct from p_compra or v_previa.registrada_por is distinct from v_actor
      or v_previa.solicitud is distinct from p_lineas or v_previa.referencia is distinct from v_ref
      or v_previa.motivo is distinct from v_motivo then
      raise exception 'La solicitud ya corresponde a otra devolución' using errcode='22023';
    end if;
    return p_id;
  end if;
  for v_item in select value from jsonb_array_elements(p_lineas) loop
    if jsonb_typeof(v_item) is distinct from 'object'
      or coalesce(v_item->>'linea','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or coalesce(v_item->>'cantidad','') !~ '^[0-9]{1,5}(\.[0-9]{1,3})?$' then
      raise exception 'Línea o cantidad inválida' using errcode='22023';
    end if;
    if (v_item->>'cantidad')::numeric<=0 then
      raise exception 'La cantidad debe ser positiva' using errcode='22023';
    end if;
  end loop;
  if (select count(distinct (e->>'linea')::uuid) from jsonb_array_elements(p_lineas) e)<>jsonb_array_length(p_lineas) then
    raise exception 'No repitas líneas' using errcode='22023';
  end if;
  if (select count(*) from public.lineas_compra_erp l join jsonb_array_elements(p_lineas) e
      on l.id=(e->>'linea')::uuid where l.compra_id=p_compra)<>jsonb_array_length(p_lineas) then
    raise exception 'La línea no pertenece a la orden' using errcode='22023';
  end if;
  insert into public.devoluciones_proveedor_erp(id,compra_id,proveedor_id,referencia,motivo,solicitud,registrada_por)
    values(p_id,p_compra,v_compra.proveedor_id,v_ref,v_motivo,p_lineas,v_actor);
  perform pg_advisory_xact_lock_shared(202611300002);
  for v_linea in select l.* from public.lineas_compra_erp l join jsonb_array_elements(p_lineas) e
    on l.id=(e->>'linea')::uuid where l.compra_id=p_compra
    order by l.producto collate "C",l.almacen collate "C",l.orden loop
    select (e->>'cantidad')::numeric into v_cantidad from jsonb_array_elements(p_lineas) e where (e->>'linea')::uuid=v_linea.id;
    select coalesce(sum(d.cantidad),0) into v_devuelta from public.devoluciones_proveedor_lineas_erp d where d.linea_id=v_linea.id;
    if v_cantidad>v_linea.cantidad-v_devuelta then
      raise exception 'La cantidad supera lo que queda por devolver' using errcode='22023';
    end if;
    perform 1 from public.productos p where p.legacy_id=v_linea.producto for no key update;
    select s.cantidad into v_saldo from public.saldos_stock_erp s
      where s.producto_id=v_linea.producto and s.almacen=v_linea.almacen for update;
    if coalesce(v_saldo,0)-privado.reservado_stock_erp(v_linea.producto,v_linea.almacen)<v_cantidad then
      raise exception 'Stock disponible insuficiente para devolver' using errcode='22023';
    end if;
    v_credito:=round((v_devuelta+v_cantidad)*v_linea.costo_unitario,2)-round(v_devuelta*v_linea.costo_unitario,2);
    v_mov:=privado.registrar_movimiento_stock_erp(v_linea.producto,v_linea.almacen,-v_cantidad,'devolucion_proveedor',p_id,null,null);
    insert into public.devoluciones_proveedor_lineas_erp(devolucion_id,linea_id,cantidad,credito,movimiento_id)
      values(p_id,v_linea.id,v_cantidad,v_credito,v_mov);
    v_total:=v_total+v_credito;
  end loop;
  update public.devoluciones_proveedor_erp set credito=v_total where id=p_id;
  update public.compras_erp set credito_devoluciones=credito_devoluciones+v_total where id=p_compra;
  return p_id;
end $$;
revoke all on function public.devolver_compra_erp(uuid,uuid,jsonb,text,text) from public,anon,authenticated,service_role;
grant execute on function public.devolver_compra_erp(uuid,uuid,jsonb,text,text) to authenticated;

create function public.detalle_devoluciones_compra_erp(p_compra uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id',d.id,'numero',d.numero,'referencia',d.referencia,'motivo',d.motivo,
      'fecha',d.registrada,'credito',d.credito,'valor_kardex',x.valor,'diferencia',d.credito-x.valor) order by d.numero desc)
    from public.devoluciones_proveedor_erp d
    cross join lateral(select coalesce(sum(m.costo_total),0) as valor
      from public.devoluciones_proveedor_lineas_erp l join public.movimientos_stock_erp m on m.id=l.movimiento_id
      where l.devolucion_id=d.id) x
    where d.compra_id=p_compra
  ),'[]'::jsonb);
end $$;
revoke all on function public.detalle_devoluciones_compra_erp(uuid) from public,anon,authenticated,service_role;
grant execute on function public.detalle_devoluciones_compra_erp(uuid) to authenticated;


-- Cantidades disponibles para devolver (límite de la compra y stock libre actual).
create function public.lineas_devolucion_compra_erp(p_compra uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  if not exists(select 1 from public.compras_erp c where c.id=p_compra and c.recibida_en is not null and c.anulada is null) then
    raise exception 'La orden debe estar recibida y vigente' using errcode='22023';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id',l.id,'nombre',l.producto_nombre,'almacen',l.almacen,
      'recibida',l.cantidad,'devuelta',x.devuelta,'maximo',
      greatest(least(l.cantidad-x.devuelta,floor((coalesce(s.cantidad,0)-privado.reservado_stock_erp(l.producto,l.almacen))*1000)/1000),0)) order by l.orden)
    from public.lineas_compra_erp l
    left join public.saldos_stock_erp s on s.producto_id=l.producto and s.almacen=l.almacen
    cross join lateral(select coalesce(sum(d.cantidad),0) as devuelta from public.devoluciones_proveedor_lineas_erp d where d.linea_id=l.id) x
    where l.compra_id=p_compra
  ),'[]'::jsonb);
end $$;
revoke all on function public.lineas_devolucion_compra_erp(uuid) from public,anon,authenticated,service_role;
grant execute on function public.lineas_devolucion_compra_erp(uuid) to authenticated;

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
      ('20261207101100','devoluciones_proveedor');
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
