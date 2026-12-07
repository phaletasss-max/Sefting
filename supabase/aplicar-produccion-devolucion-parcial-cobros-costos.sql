-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261207101700_devolucion_parcial_cobros_costos.sql … 20261207101700_devolucion_parcial_cobros_costos.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regclass('public.ajustes_devolucion_parcial_erp') is not null) then
    raise exception 'Falta una migración anterior (20261207101600_devolucion_parcial_reportes). Aplica primero las migraciones previas.';
  end if;
  if to_regclass('public.costos_recuperados_devolucion_erp') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207101700_devolucion_parcial_cobros_costos.sql
-- ---------------------------------------------------------------------

-- PT-09.2: cobro posterior por saldo neto y costo recuperado exclusivamente de reposición real.
-- Núcleo todavía privado. No se permite anulación total, cambio de moneda ni CPE posterior.
create or replace function privado.proteger_venta_devolucion_parcial() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  v_venta uuid;
  v_total numeric;
  v_d privado.devoluciones_parciales_erp;
  v_cobrado numeric;
begin
  if tg_table_name='ventas_taller' then v_venta:=old.id;
  else v_venta:=new.venta_id; end if;
  select total into v_total from public.ventas_taller where id=v_venta for update;
  select * into v_d from privado.devoluciones_parciales_erp where venta_id=v_venta;
  if not found then return new; end if;
  if tg_table_name<>'ventas_taller_cobros' then
    raise exception 'Venta con devolución parcial: requiere el flujo de conciliación' using errcode='22023';
  end if;
  -- Validación común también para inserts desde otros RPC; no admitir USD/adelantos.
  if new.moneda is distinct from 'PEN' or new.adelanto_id is not null then
    raise exception 'Solo cobro directo en soles después de devolución parcial' using errcode='22023';
  end if;
  select coalesce(sum(importe),0) into v_cobrado from public.ventas_taller_cobros where venta_id=v_venta;
  if new.importe>v_total-(v_d.base_cent+v_d.igv_cent-v_d.reembolso_cent)::numeric/100-v_cobrado then
    raise exception 'El cobro excede el saldo neto de devolución parcial' using errcode='22023';
  end if;
  return new;
end $$;

create or replace function public.registrar_cobro_taller(
  p_id uuid, p_venta uuid, p_importe numeric, p_medio text, p_referencia text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_total numeric;
  v_pagado numeric;
  v_cobro public.ventas_taller_cobros;
  v_referencia text := nullif(btrim(p_referencia), '');
  v_numero bigint;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;

  if p_id is null or p_importe is null or p_importe <= 0 or scale(p_importe) > 2
    or coalesce(p_medio, '') not in ('efectivo','tarjeta','transferencia','billetera','yape','plin')
    or length(v_referencia) > 100 then
    raise exception 'Cobro inválido' using errcode = '22023';
  end if;
  if p_medio in ('yape', 'plin') and (v_referencia is null or v_referencia !~ '^[A-Za-z0-9-]{3,40}$') then
    raise exception 'Escribe el número de operación de % (de 3 a 40 letras o números)',
      case p_medio when 'yape' then 'Yape' else 'Plin' end
      using errcode = '22023';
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

  if p_medio in ('yape', 'plin') then
    select v.numero into v_numero
    from public.ventas_taller_cobros c join public.ventas_taller v on v.id = c.venta_id
    where c.medio = p_medio and upper(c.referencia) = upper(v_referencia)
    limit 1;
    if found then
      raise exception 'La operación % de % ya se registró en la venta NV-%',
        v_referencia, case p_medio when 'yape' then 'Yape' else 'Plin' end, v_numero
        using errcode = '22023';
    end if;
  end if;

  -- La venta sigue teniendo su total original; se cobra solamente el saldo ajustado.
  v_total:=v_total-coalesce((select (d.base_cent+d.igv_cent-d.reembolso_cent)::numeric/100
    from privado.devoluciones_parciales_erp d where d.venta_id=p_venta),0);
  select coalesce(sum(importe), 0) into v_pagado from public.ventas_taller_cobros where venta_id = p_venta;
  if p_importe > v_total - v_pagado then
    raise exception 'El cobro excede el saldo' using errcode = '22023';
  end if;
  insert into public.ventas_taller_cobros (id, venta_id, importe, medio, referencia, registrado_por)
  values (p_id, p_venta, p_importe, p_medio, v_referencia, auth.uid());
  return p_id;
end $$;

create or replace function public.contexto_devolucion_parcial_erp(p_venta uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v public.ventas_taller;
  v_cobrado numeric;
  v_base numeric;
  v_igv numeric;
  v_lineas jsonb;
begin
  if auth.uid() is null or coalesce(privado.rol_sistema(),'') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  select * into v from public.ventas_taller where id=p_venta;
  if not found or v.anulada is not null or v.solicitud_mostrador is null or v.moneda<>'PEN' then
    raise exception 'Solo ventas directas de mostrador vigentes en soles' using errcode='22023';
  end if;
  if exists(select 1 from privado.devoluciones_parciales_erp d where d.venta_id=p_venta) then
    raise exception 'La venta ya tiene una devolución parcial ejecutada; aún no se admiten devoluciones sucesivas' using errcode='22023';
  end if;
  if exists(select 1 from public.ventas_taller_cobros c where c.venta_id=v.id
    and (c.moneda<>'PEN' or c.adelanto_id is not null)) then
    raise exception 'La venta requiere conciliación de adelantos o moneda extranjera' using errcode='22023';
  end if;
  if exists(select 1 from public.devoluciones_mostrador d where d.venta_id=v.id)
    or exists(select 1 from public.notas_credito_erp n where n.venta_id=v.id) then
    raise exception 'La venta ya tiene una devolución o nota de crédito' using errcode='22023';
  end if;
  if (select count(*) from public.ventas_taller_items i where i.venta_id=v.id) not between 1 and 100
    or exists(select 1 from public.ventas_taller_items i where i.venta_id=v.id
      and (i.tipo<>'repuesto' or i.producto_id is null or i.almacen is null or i.precio_con_igv is null)) then
    raise exception 'No existe desglose verificable de la venta' using errcode='22023';
  end if;
  -- Una salida inequívoca por línea. No atribuir por descripción ni adivinar un costo.
  if exists(
    select 1 from public.ventas_taller_items i where i.venta_id=v.id and (
      (select count(*) from public.ventas_taller_items j where j.venta_id=v.id
        and j.producto_id=i.producto_id and j.almacen=i.almacen)<>1
      or (select count(*) from public.movimientos_stock_erp m where m.referencia=v.id
        and m.tipo='venta' and m.producto_id=i.producto_id and m.almacen=i.almacen)<>1
      or not exists(select 1 from public.movimientos_stock_erp m where m.referencia=v.id
        and m.tipo='venta' and m.producto_id=i.producto_id and m.almacen=i.almacen
        and m.variacion=-i.cantidad and m.costo_unitario is not null)
    )
  ) then raise exception 'No se puede identificar la salida original de cada línea' using errcode='22023'; end if;
  select sum(i.subtotal),sum(round(i.cantidad*i.precio_con_igv,2)-i.subtotal),
    jsonb_agg(jsonb_build_object(
      'id',i.id,'venta_id',i.venta_id,'tipo',i.tipo,'descripcion',i.descripcion,
      'cantidad',(i.cantidad*1000)::bigint,'base',(i.subtotal*100)::bigint,
      'igv',((round(i.cantidad*i.precio_con_igv,2)-i.subtotal)*100)::bigint,
      'devuelta',0,'base_devuelta',0,'igv_devuelto',0,'origen_id',m.id,
      'almacen',i.almacen) order by i.orden)
    into v_base,v_igv,v_lineas
  from public.ventas_taller_items i
  join public.movimientos_stock_erp m on m.referencia=v.id and m.tipo='venta'
    and m.producto_id=i.producto_id and m.almacen=i.almacen
  where i.venta_id=v.id;
  if v_base is distinct from v.subtotal or v_igv is distinct from v.igv then
    raise exception 'Las líneas no concilian con los importes originales' using errcode='22023';
  end if;
  select coalesce(sum(importe),0) into v_cobrado from public.ventas_taller_cobros where venta_id=v.id;
  if v_cobrado>v.total then raise exception 'Existe un exceso de cobro previo' using errcode='22023'; end if;
  return jsonb_build_object('id',v.id,'base',(v_base*100)::bigint,'igv',(v_igv*100)::bigint,
    'cobrado',(v_cobrado*100)::bigint,'reembolsado',0,'anulada',false,'lineas',v_lineas,
    'requiere_revision_fiscal',exists(select 1 from public.cpe_ventas_erp c where c.venta_id=v.id));
end $$;

-- Vista sin acceso a costos desde vendedor/caja. No resta costo de un producto que no volvió.
create view public.costos_recuperados_devolucion_erp with (security_barrier=true) as
select d.venta_id,d.base_cent::numeric/100 as base_ajuste,
  coalesce(sum(m.costo_total),0)::numeric(12,2) as costo_recuperado
from privado.devoluciones_parciales_erp d
join privado.devoluciones_parciales_lineas_erp l on l.devolucion_id=d.id
left join public.movimientos_stock_erp m on m.id=l.movimiento_id
where (select privado.rol_sistema())='admin'
group by d.venta_id,d.base_cent;
revoke all on public.costos_recuperados_devolucion_erp from public,anon,authenticated,service_role;
grant select on public.costos_recuperados_devolucion_erp to authenticated;

create or replace view public.costo_ventas_erp with (security_invoker=true) as
select v.id as venta_id,v.numero,v.registrada,v.anulada,
  (v.subtotal-coalesce(a.base_ajuste,0))::numeric(12,2) as venta_neta,
  (coalesce(sum(c.costo_total),0)-coalesce(a.costo_recuperado,0))::numeric(12,2) as costo_total,
  (v.subtotal-coalesce(a.base_ajuste,0)-coalesce(sum(c.costo_total),0)+coalesce(a.costo_recuperado,0))::numeric(12,2) as utilidad_bruta,
  count(*) filter(where c.id is not null and c.costo_unitario is null)=0
    and coalesce(sum(c.costo_total),0)>=coalesce(a.costo_recuperado,0) as costo_completo,
  v.subtotal as base_original,coalesce(a.base_ajuste,0) as ajuste_parcial,
  coalesce(a.costo_recuperado,0) as costo_recuperado
from public.ventas_taller v
join public.costos_venta_erp c on c.venta_id=v.id
left join public.costos_recuperados_devolucion_erp a on a.venta_id=v.id
where (select privado.rol_sistema())='admin'
group by v.id,a.base_ajuste,a.costo_recuperado;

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
      ('20261207101700','devolucion_parcial_cobros_costos');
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
