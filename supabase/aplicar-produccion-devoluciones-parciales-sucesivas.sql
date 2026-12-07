-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261207101900_devoluciones_parciales_sucesivas.sql … 20261207101900_devoluciones_parciales_sucesivas.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regclass('privado.control_devoluciones_parciales_erp') is not null) then
    raise exception 'Falta una migración anterior (20261207101800_fase_comercial_devoluciones). Aplica primero las migraciones previas.';
  end if;
  if to_regclass('public.acumulado_devolucion_erp') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207101900_devoluciones_parciales_sucesivas.sql
-- ---------------------------------------------------------------------

-- PT-09.2: devoluciones parciales sucesivas, acumulación exacta por línea y por cobro.
-- No habilita el interruptor; sigue excluyendo ventas de taller, adelantos, USD y CPE.
alter table privado.devoluciones_parciales_erp drop constraint devoluciones_parciales_erp_venta_id_key;
create index devoluciones_parciales_venta_idx on privado.devoluciones_parciales_erp(venta_id,registrada);
create index devoluciones_parciales_lineas_linea_idx on privado.devoluciones_parciales_lineas_erp(linea_id);
create index devoluciones_parciales_cobros_cobro_idx on privado.devoluciones_parciales_cobros_erp(cobro_id);

create view privado.acumulado_linea_devolucion_erp as
select linea_id,sum(cantidad_mil) as cantidad_mil,sum(base_cent) as base_cent,sum(igv_cent) as igv_cent
from privado.devoluciones_parciales_lineas_erp group by linea_id;
revoke all on privado.acumulado_linea_devolucion_erp from public,anon,authenticated,service_role;

create view public.acumulado_devolucion_erp with (security_barrier=true) as
select venta_id,sum(base_ajuste) as base_ajuste,sum(igv_ajuste) as igv_ajuste,
  sum(total_ajuste) as total_ajuste,sum(reembolso) as reembolso
from public.ajustes_devolucion_parcial_erp group by venta_id;
revoke all on public.acumulado_devolucion_erp from public,anon,authenticated,service_role;
grant select on public.acumulado_devolucion_erp to authenticated;

create or replace function public.contexto_devolucion_parcial_erp(p_venta uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v public.ventas_taller;
  v_cobrado numeric;
  v_base numeric;
  v_igv numeric;
  v_lineas jsonb;
  v_devuelto numeric;
  v_reembolsado numeric;
begin
  if auth.uid() is null or coalesce(privado.rol_sistema(),'') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  select * into v from public.ventas_taller where id=p_venta;
  if not found or v.anulada is not null or v.solicitud_mostrador is null or v.moneda<>'PEN' then
    raise exception 'Solo ventas directas de mostrador vigentes en soles' using errcode='22023';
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
      'devuelta',coalesce(a.cantidad_mil,0),'base_devuelta',coalesce(a.base_cent,0),'igv_devuelto',coalesce(a.igv_cent,0),'origen_id',m.id,
      'almacen',i.almacen) order by i.orden)
    into v_base,v_igv,v_lineas
  from public.ventas_taller_items i
  join public.movimientos_stock_erp m on m.referencia=v.id and m.tipo='venta'
    and m.producto_id=i.producto_id and m.almacen=i.almacen
  left join privado.acumulado_linea_devolucion_erp a on a.linea_id=i.id
  where i.venta_id=v.id;
  if v_base is distinct from v.subtotal or v_igv is distinct from v.igv then
    raise exception 'Las líneas no concilian con los importes originales' using errcode='22023';
  end if;
  select coalesce(sum(importe),0) into v_cobrado from public.ventas_taller_cobros where venta_id=v.id;
  select coalesce(sum(base_cent+igv_cent),0)/100,coalesce(sum(reembolso_cent),0)/100
    into v_devuelto,v_reembolsado from privado.devoluciones_parciales_erp where venta_id=v.id;
  if v_cobrado-v_reembolsado>v.total-v_devuelto then raise exception 'Existe un exceso de cobro previo' using errcode='22023'; end if;
  return jsonb_build_object('id',v.id,'base',(v_base*100)::bigint,'igv',(v_igv*100)::bigint,
    'cobrado',(v_cobrado*100)::bigint,'reembolsado',(v_reembolsado*100)::bigint,'anulada',false,'lineas',v_lineas,
    'requiere_revision_fiscal',exists(select 1 from public.cpe_ventas_erp c where c.venta_id=v.id));
end $$;

create or replace function public.guardar_solicitud_devolucion_parcial_erp(p_id uuid,p_venta uuid,p_motivo text,p_lineas jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_actor uuid:=auth.uid();
  v_motivo text:=btrim(coalesce(p_motivo,''));
  v_prev privado.solicitudes_devolucion_parcial_erp;
  v_ctx jsonb;
  v_item jsonb;
  v_linea jsonb;
  v_cantidad bigint;
  v_base bigint:=0;
  v_igv bigint:=0;
  v_b bigint;
  v_i bigint;
  v_total bigint;
  v_neto bigint;
  v_cobrado bigint;
  v_reembolso bigint;
  v_partidas jsonb:='[]'::jsonb;
  v_prop jsonb;
begin
  if v_actor is null or coalesce(privado.rol_sistema(),'') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  if p_id is null or p_venta is null or length(v_motivo) not between 3 and 240
    or jsonb_typeof(p_lineas) is distinct from 'array' then
    raise exception 'Solicitud inválida' using errcode='22023';
  end if;
  if jsonb_array_length(p_lineas) not between 1 and 100 then raise exception 'Selecciona líneas' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('solicitud-devolucion:'||p_id::text,0));
  perform 1 from public.ventas_taller where id=p_venta for update;
  if not found then raise exception 'Venta no encontrada' using errcode='22023'; end if;
  select * into v_prev from privado.solicitudes_devolucion_parcial_erp where id=p_id;
  if found then
    if v_prev.venta_id is distinct from p_venta or v_prev.operador_id is distinct from v_actor
      or v_prev.motivo is distinct from v_motivo or v_prev.solicitud is distinct from p_lineas then
      raise exception 'La solicitud corresponde a otra propuesta' using errcode='22023';
    end if;
    return v_prev.propuesta;
  end if;
  v_ctx:=public.contexto_devolucion_parcial_erp(p_venta);
  for v_item in select value from jsonb_array_elements(p_lineas) loop
    if jsonb_typeof(v_item) is distinct from 'object'
      or coalesce(v_item->>'linea_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or coalesce(v_item->>'cantidad','') !~ '^[0-9]{1,8}$'
      or jsonb_typeof(v_item->'devolver_stock') is distinct from 'boolean' then
      raise exception 'Línea inválida' using errcode='22023';
    end if;
    v_cantidad:=(v_item->>'cantidad')::bigint;
    select value into v_linea from jsonb_array_elements(v_ctx->'lineas')
      where (value->>'id')::uuid=(v_item->>'linea_id')::uuid;
    if not found or v_cantidad<=0 or v_cantidad>(v_linea->>'cantidad')::bigint-(v_linea->>'devuelta')::bigint then
      raise exception 'Cantidad o línea fuera de la venta' using errcode='22023';
    end if;
    if exists(select 1 from jsonb_array_elements(v_partidas) p where p->>'linea_id'=v_linea->>'id') then
      raise exception 'No repitas líneas' using errcode='22023';
    end if;
    v_b:=round((v_linea->>'base')::numeric*(v_cantidad+(v_linea->>'devuelta')::bigint)/(v_linea->>'cantidad')::numeric)-(v_linea->>'base_devuelta')::bigint;
    v_i:=round((v_linea->>'igv')::numeric*(v_cantidad+(v_linea->>'devuelta')::bigint)/(v_linea->>'cantidad')::numeric)-(v_linea->>'igv_devuelto')::bigint;
    v_base:=v_base+v_b; v_igv:=v_igv+v_i;
    v_partidas:=v_partidas||jsonb_build_array(jsonb_build_object(
      'linea_id',v_linea->>'id','cantidad',v_cantidad,'base',v_b,'igv',v_i,'total',v_b+v_i,
      'cantidad_restante',(v_linea->>'cantidad')::bigint-(v_linea->>'devuelta')::bigint-v_cantidad,
      'devolver_stock',(v_item->>'devolver_stock')::boolean,'origen_id',v_linea->>'origen_id'));
  end loop;
  v_total:=v_base+v_igv;
  v_neto:=(v_ctx->>'base')::bigint+(v_ctx->>'igv')::bigint-v_total-coalesce((select sum((l->>'base_devuelta')::bigint+(l->>'igv_devuelto')::bigint) from jsonb_array_elements(v_ctx->'lineas') l),0);
  if v_neto<=0 or v_total<=0 then raise exception 'No se admite una devolución total por este flujo parcial' using errcode='22023'; end if;
  v_cobrado:=(v_ctx->>'cobrado')::bigint-(v_ctx->>'reembolsado')::bigint;
  v_reembolso:=greatest(v_cobrado-v_neto,0);
  v_prop:=jsonb_build_object('id',p_id,'venta_id',p_venta,'estado','propuesta','base',v_base,'igv',v_igv,
    'total',v_total,'neto_nuevo',v_neto,'reembolso',v_reembolso,'saldo_nuevo',greatest(v_neto-v_cobrado,0),
    'reduccion_deuda',v_total-v_reembolso,'requiere_revision_fiscal',v_ctx->'requiere_revision_fiscal','partidas',v_partidas);
  insert into privado.solicitudes_devolucion_parcial_erp(id,venta_id,operador_id,motivo,solicitud,contexto,propuesta)
    values(p_id,p_venta,v_actor,v_motivo,p_lineas,v_ctx,v_prop);
  return v_prop;
end $$;

create or replace function privado.ejecutar_devolucion_parcial_erp(p_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  v_actor uuid:=auth.uid();
  s privado.solicitudes_devolucion_parcial_erp;
  d privado.devoluciones_parciales_erp;
  v_ctx jsonb;
  v_prop jsonb;
  v_partida jsonb;
  v_linea public.ventas_taller_items;
  v_origen public.movimientos_stock_erp;
  v_cobro public.ventas_taller_cobros;
  v_reembolso bigint;
  v_pendiente bigint;
  v_asignado bigint;
  v_turno uuid;
  v_caja uuid;
  v_mov uuid;
  v_numero bigint;
begin
  if v_actor is null or privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  select * into s from privado.solicitudes_devolucion_parcial_erp where id=p_id;
  if not found then raise exception 'Propuesta no encontrada' using errcode='22023'; end if;
  select numero into v_numero from public.ventas_taller where id=s.venta_id for update;
  select * into d from privado.devoluciones_parciales_erp where id=p_id;
  if found then
    if d.operador_id is distinct from v_actor then
      raise exception 'La devolución ya fue ejecutada por otro operador' using errcode='22023';
    end if;
    return d.id;
  end if;
  v_ctx:=public.contexto_devolucion_parcial_erp(s.venta_id);
  if v_ctx is distinct from s.contexto then
    raise exception 'La venta cambió: genera una nueva propuesta' using errcode='22023';
  end if;
  if (v_ctx->>'requiere_revision_fiscal')::boolean then
    raise exception 'Requiere nota de crédito parcial antes de ejecutar' using errcode='22023';
  end if;
  v_prop:=s.propuesta;
  if (v_prop->>'total')::bigint<=0 or (v_prop->>'neto_nuevo')::bigint<=0 then
    raise exception 'Usa el flujo de devolución total o una propuesta de importe positivo' using errcode='22023';
  end if;
  v_reembolso:=(v_prop->>'reembolso')::bigint;
  if v_reembolso>0 then
    if exists(select 1 from public.ventas_taller_cobros where venta_id=s.venta_id and medio<>'efectivo') then
      raise exception 'Reembolso no efectivo requiere conciliación por medio de pago' using errcode='22023';
    end if;
    perform privado.bloquear_caja(v_actor);
    select id into v_turno from public.caja_turnos where operador_id=v_actor and cerrada is null;
    if not found then raise exception 'Abre un turno de caja para devolver efectivo' using errcode='22023'; end if;
    v_caja:=public.registrar_movimiento_caja(gen_random_uuid(),v_turno,'retiro',
      round(v_reembolso::numeric/100,2),'Devolución parcial NV-'||v_numero);
  end if;

  insert into privado.devoluciones_parciales_erp(id,venta_id,operador_id,base_cent,igv_cent,reembolso_cent,
    reduccion_deuda_cent,movimiento_caja_id)
    values(p_id,s.venta_id,v_actor,(v_prop->>'base')::bigint,(v_prop->>'igv')::bigint,v_reembolso,
      (v_prop->>'reduccion_deuda')::bigint,v_caja);

  -- Mismo orden de bloqueo que el kardex, y vinculación al movimiento original.
  perform pg_advisory_xact_lock_shared(202611300002);
  for v_partida in select p.value from jsonb_array_elements(v_prop->'partidas') p
    join public.ventas_taller_items i on i.id=(p.value->>'linea_id')::uuid
    order by i.producto_id collate "C",i.almacen collate "C",i.orden loop
    select * into strict v_linea from public.ventas_taller_items where id=(v_partida->>'linea_id')::uuid
      and venta_id=s.venta_id;
    perform 1 from public.productos where legacy_id=v_linea.producto_id for no key update;
    select * into strict v_origen from public.movimientos_stock_erp
      where id=(v_partida->>'origen_id')::uuid and referencia=s.venta_id and tipo='venta'
        and producto_id=v_linea.producto_id and almacen=v_linea.almacen
        and variacion=-v_linea.cantidad for share;
    if v_origen.costo_unitario is null or exists(
      select 1 from public.movimientos_stock_erp m where m.origen_id=v_origen.id and m.tipo='devolucion'
      and not exists(select 1 from privado.devoluciones_parciales_lineas_erp dl where dl.movimiento_id=m.id)
    ) or (v_partida->>'cantidad')::bigint + coalesce((select sum(dl.cantidad_mil)
        from privado.devoluciones_parciales_lineas_erp dl where dl.linea_id=v_linea.id),0)>v_linea.cantidad*1000 then
      raise exception 'La salida original ya fue revertida o no tiene costo' using errcode='22023';
    end if;
    v_mov:=null;
    if (v_partida->>'devolver_stock')::boolean then
      v_mov:=privado.registrar_movimiento_stock_erp(v_linea.producto_id,v_linea.almacen,
        round((v_partida->>'cantidad')::numeric/1000,3),'devolucion',s.venta_id,null,v_origen.id);
    end if;
    insert into privado.devoluciones_parciales_lineas_erp(devolucion_id,linea_id,cantidad_mil,base_cent,igv_cent,
      origen_id,movimiento_id) values(p_id,v_linea.id,(v_partida->>'cantidad')::bigint,
      (v_partida->>'base')::bigint,(v_partida->>'igv')::bigint,v_origen.id,v_mov);
  end loop;
  if (select count(*) from privado.devoluciones_parciales_lineas_erp where devolucion_id=p_id)
    <>jsonb_array_length(v_prop->'partidas') then
    raise exception 'Detalle incompleto' using errcode='22023';
  end if;

  -- Vincula el retiro a cobros originales. FIFO explícito; no altera el cobro ni lo borra.
  v_pendiente:=v_reembolso;
  for v_cobro in select * from public.ventas_taller_cobros where venta_id=s.venta_id and medio='efectivo'
    order by registrado,id loop
    exit when v_pendiente=0;
    v_asignado:=least(v_pendiente,(v_cobro.importe*100)::bigint-coalesce((select sum(dc.importe_cent) from privado.devoluciones_parciales_cobros_erp dc where dc.cobro_id=v_cobro.id),0));
    if v_asignado<=0 then continue; end if;
    insert into privado.devoluciones_parciales_cobros_erp(devolucion_id,cobro_id,importe_cent)
      values(p_id,v_cobro.id,v_asignado);
    v_pendiente:=v_pendiente-v_asignado;
  end loop;
  if v_pendiente<>0 then raise exception 'No se pudo conciliar el reembolso' using errcode='22023'; end if;
  return p_id;
end $$;

create or replace function privado.proteger_venta_devolucion_parcial() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  v_venta uuid;
  v_total numeric;
  v_ajuste numeric;
  v_cobrado numeric;
begin
  if tg_table_name='ventas_taller' then v_venta:=old.id;
  else v_venta:=new.venta_id; end if;
  select total into v_total from public.ventas_taller where id=v_venta for update;
  select sum(base_cent+igv_cent-reembolso_cent)::numeric/100 into v_ajuste from privado.devoluciones_parciales_erp where venta_id=v_venta;
  if v_ajuste is null then return new; end if;
  if tg_table_name<>'ventas_taller_cobros' then
    raise exception 'Venta con devolución parcial: requiere el flujo de conciliación' using errcode='22023';
  end if;
  -- Validación común también para inserts desde otros RPC; no admitir USD/adelantos.
  if new.moneda is distinct from 'PEN' or new.adelanto_id is not null then
    raise exception 'Solo cobro directo en soles después de devolución parcial' using errcode='22023';
  end if;
  select coalesce(sum(importe),0) into v_cobrado from public.ventas_taller_cobros where venta_id=v_venta;
  if new.importe>v_total-v_ajuste-v_cobrado then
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
  v_total:=v_total-coalesce((select sum(d.base_cent+d.igv_cent-d.reembolso_cent)::numeric/100
    from privado.devoluciones_parciales_erp d where d.venta_id=p_venta),0);
  select coalesce(sum(importe), 0) into v_pagado from public.ventas_taller_cobros where venta_id = p_venta;
  if p_importe > v_total - v_pagado then
    raise exception 'El cobro excede el saldo' using errcode = '22023';
  end if;
  insert into public.ventas_taller_cobros (id, venta_id, importe, medio, referencia, registrado_por)
  values (p_id, p_venta, p_importe, p_medio, v_referencia, auth.uid());
  return p_id;
end $$;

create or replace function public.cuentas_por_cobrar_erp(
  p_vista text, p_corte date, p_buscar text, p_tramo integer, p_limite integer, p_desde integer
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_hoy date := (now() at time zone 'America/Lima')::date;
  v_corte date := coalesce(p_corte, v_hoy);
  v_fin timestamptz;
  v_vista text := coalesce(nullif(p_vista, ''), 'demo');
  v_buscar text := lower(btrim(coalesce(p_buscar, '')));
  v_limite integer := coalesce(p_limite, 25);
  v_desde integer := coalesce(p_desde, 0);
  v_resultado jsonb;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','vendedor','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if v_vista not in ('demo','ruc') then
    raise exception 'Vista inválida: usa demo o ruc' using errcode = '22023';
  end if;
  if v_corte > v_hoy or v_corte < date '2000-01-01' then
    raise exception 'La fecha de corte no puede ser futura' using errcode = '22023';
  end if;
  if p_tramo is not null and p_tramo not between 0 and 3 then
    raise exception 'Tramo de antigüedad inválido' using errcode = '22023';
  end if;
  if v_limite not between 1 and 10000 or v_desde not between 0 and 1000000 or length(v_buscar) > 80 then
    raise exception 'Paginación o búsqueda inválida' using errcode = '22023';
  end if;
  v_fin := (v_corte + 1)::timestamp at time zone 'America/Lima';

  with base as (
    select v.id, v.numero, v.registrada, v.total, v.documento, v.placa,
      coalesce(v.cliente_mostrador_id, vi.cliente_id) as cliente_id,
      coalesce(c.nombre, v.cliente) as cliente,
      v.total - coalesce((select sum(d.base_cent+d.igv_cent-d.reembolso_cent)::numeric/100
        from privado.devoluciones_parciales_erp d where d.venta_id=v.id and d.registrada<v_fin),0)
      - coalesce((
        select sum(k.importe) from public.ventas_taller_cobros k
        where k.venta_id = v.id and k.registrado < v_fin
      ), 0) as saldo,
      v_corte - (v.registrada at time zone 'America/Lima')::date as dias
    from public.ventas_taller v
    left join public.visitas vi on vi.id = v.visita_id
    left join public.clientes c on c.id = coalesce(v.cliente_mostrador_id, vi.cliente_id)
    where v.registrada < v_fin
      and (v.anulada is null or v.anulada >= v_fin)
      and (v_vista = 'demo' or (
        exists (select 1 from public.cpe_ventas_erp e
          where e.venta_id = v.id and e.ambiente = 'produccion' and e.estado = 'aceptado')
        and not exists (select 1 from public.notas_credito_erp n
          where n.venta_id = v.id and n.ambiente = 'produccion' and n.estado = 'aceptado')))
  ), pendientes as (
    select b.*, case when b.dias <= 30 then 0 when b.dias <= 60 then 1 when b.dias <= 90 then 2 else 3 end as tramo
    from base b where b.saldo > 0
  ), filtradas as (
    select * from pendientes p
    where (p_tramo is null or p.tramo = p_tramo)
      and (v_buscar = '' or lower(concat_ws(' ', p.cliente, p.documento, p.placa, 'NV-' || p.numero))
        like '%' || v_buscar || '%')
  ), clientes as (
    select f.cliente_id, min(f.cliente) as cliente, min(f.documento) as documento,
      jsonb_build_array(
        coalesce(sum(f.saldo) filter (where f.tramo = 0), 0),
        coalesce(sum(f.saldo) filter (where f.tramo = 1), 0),
        coalesce(sum(f.saldo) filter (where f.tramo = 2), 0),
        coalesce(sum(f.saldo) filter (where f.tramo = 3), 0)) as tramos,
      sum(f.saldo) as total, count(*) as ventas,
      coalesce((select sum(privado.disponible_adelanto(a.id)) from public.adelantos_erp a
        where f.cliente_id is not null and a.cliente_id = f.cliente_id
          and coalesce(a.destino, '') <> 'devolucion'), 0) as saldo_favor
    from filtradas f
    -- Las ventas sin cliente registrado se listan una por una.
    group by f.cliente_id, case when f.cliente_id is null then f.id end
  )
  select jsonb_build_object(
    'corte', v_corte,
    'vista', v_vista,
    'total', coalesce((select sum(saldo) from pendientes), 0),
    'cantidad_total', (select count(*) from pendientes),
    'saldos', jsonb_build_array(
      coalesce((select sum(saldo) from filtradas where tramo = 0), 0),
      coalesce((select sum(saldo) from filtradas where tramo = 1), 0),
      coalesce((select sum(saldo) from filtradas where tramo = 2), 0),
      coalesce((select sum(saldo) from filtradas where tramo = 3), 0)),
    'total_filtrado', coalesce((select sum(saldo) from filtradas), 0),
    'cantidad', (select count(*) from filtradas),
    'clientes', coalesce((select jsonb_agg(jsonb_build_object(
        'cliente_id', k.cliente_id, 'cliente', k.cliente, 'documento', k.documento, 'tramos', k.tramos,
        'total', k.total, 'ventas', k.ventas, 'saldo_favor', k.saldo_favor
      ) order by k.total desc, k.cliente) from clientes k), '[]'::jsonb),
    'ventas', coalesce((select jsonb_agg(to_jsonb(p) order by p.registrada, p.id) from (
        select f.id, f.numero, f.registrada, f.cliente_id, f.cliente, f.documento, f.placa, f.total, f.saldo,
          f.dias, f.tramo
        from filtradas f order by f.registrada, f.id offset v_desde limit v_limite
      ) p), '[]'::jsonb)
  ) into v_resultado;
  return v_resultado;
end $$;

create or replace function public.estado_cuenta_cliente(p_cliente uuid, p_desde date, p_hasta date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_cliente public.clientes;
  v_inicio timestamptz;
  v_fin timestamptz;
  v_resultado jsonb;
  v_saldo_ventas numeric;
  v_saldo_favor numeric;
  v_total numeric;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','vendedor','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_cliente from public.clientes where id = p_cliente;
  if not found then
    raise exception 'Cliente no encontrado' using errcode = '22023';
  end if;
  if p_desde is not null and p_hasta is not null and p_desde > p_hasta then
    raise exception 'La fecha inicial no puede ser posterior a la final' using errcode = '22023';
  end if;
  v_inicio := case when p_desde is not null then p_desde::timestamp at time zone 'America/Lima' end;
  v_fin := case when p_hasta is not null then (p_hasta + 1)::timestamp at time zone 'America/Lima' end;

  select coalesce(sum(case when v.anulada is null then v.total - coalesce(c.cobrado, 0) - coalesce((select sum(d.base_cent+d.igv_cent-d.reembolso_cent)::numeric/100 from privado.devoluciones_parciales_erp d where d.venta_id=v.id),0) else 0 end), 0)
  into v_saldo_ventas
  from public.ventas_taller v
  left join public.visitas vi on vi.id = v.visita_id
  left join lateral (select sum(k.importe) as cobrado from public.ventas_taller_cobros k where k.venta_id = v.id) c on true
  where coalesce(v.cliente_mostrador_id, vi.cliente_id) = p_cliente;
  select coalesce(sum(privado.disponible_adelanto(a.id)), 0) into v_saldo_favor
  from public.adelantos_erp a where a.cliente_id = p_cliente and coalesce(a.destino, '') <> 'devolucion';
  select coalesce(sum(m.cargo - m.abono), 0) into v_total from privado.movimientos_cuenta_cliente(p_cliente) m;

  with m as (
    select * from privado.movimientos_cuenta_cliente(p_cliente)
  ), rango as (
    select * from m
    where (v_inicio is null or m.fecha >= v_inicio) and (v_fin is null or m.fecha < v_fin)
  ), anterior as (
    select coalesce(sum(cargo - abono), 0) as saldo from m where v_inicio is not null and m.fecha < v_inicio
  )
  select jsonb_build_object(
    'cliente', jsonb_build_object('id', v_cliente.id, 'nombre', v_cliente.nombre, 'documento', v_cliente.documento,
      'activo', v_cliente.activo),
    'desde', p_desde,
    'hasta', p_hasta,
    'saldo_anterior', (select saldo from anterior),
    'movimientos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'fecha', s.fecha, 'tipo', s.tipo, 'documento', s.documento, 'venta_id', s.venta_id,
        'cargo', s.cargo, 'abono', s.abono, 'detalle', s.detalle, 'saldo', s.saldo
      ) order by s.fecha, s.orden, s.id)
      from (
        select r.*, (select saldo from anterior)
          + sum(r.cargo - r.abono) over (order by r.fecha, r.orden, r.id) as saldo
        from rango r
      ) s
    ), '[]'::jsonb),
    'totales', jsonb_build_object(
      'ventas', coalesce((select sum(cargo) from rango where tipo = 'venta'), 0),
      'anulaciones', coalesce((select sum(abono) from rango where tipo = 'anulacion'), 0),
      'cobros', coalesce((select sum(abono) from rango where tipo = 'cobro'), 0),
      'devoluciones', coalesce((select sum(cargo) from rango where tipo in ('devolucion','reembolso_parcial')), 0),
      'ajustes_devolucion_parcial', coalesce((select sum(abono) from rango where tipo='ajuste_devolucion_parcial'),0),
      'adelantos', coalesce((select sum(abono) from rango where tipo = 'adelanto'), 0),
      'adelantos_devueltos', coalesce((select sum(cargo) from rango where tipo in ('devolucion_adelanto','aplicacion_externa')), 0),
      'cargos', coalesce((select sum(cargo) from rango), 0),
      'abonos', coalesce((select sum(abono) from rango), 0)
    ),
    'saldo_final', (select saldo from anterior) + coalesce((select sum(cargo - abono) from rango), 0),
    'saldo_ventas', v_saldo_ventas,
    'saldo_favor', v_saldo_favor,
    'saldo', v_saldo_ventas - v_saldo_favor,
    'cuadra', v_total = v_saldo_ventas - v_saldo_favor
  ) into v_resultado;
  return v_resultado;
end $$;

create or replace view public.resumen_ventas_taller with (security_invoker = true) as
select v.id, v.numero, v.cotizacion_id, v.visita_id, v.cliente, v.documento, v.placa,
  v.subtotal, v.igv, v.total, v.registrada, v.registrada_por,
  c.cobrado - coalesce(d.importe, 0) - coalesce(a.reembolso,0) as cobrado,
  case when v.anulada is null then v.total - c.cobrado - coalesce(a.total_ajuste-a.reembolso,0) else 0 end as saldo,
  v.anulada, v.motivo_anulacion, c.cobrado as cobrado_bruto,
  coalesce(d.importe, 0)+coalesce(a.reembolso,0) as devuelto, d.id as devolucion_id,
  coalesce(a.total_ajuste,0) as ajuste_parcial, v.total-coalesce(a.total_ajuste,0) as total_neto,
  coalesce(a.reembolso,0) as reembolso_parcial
from public.ventas_taller v
cross join lateral (
  select coalesce(sum(importe), 0) as cobrado from public.ventas_taller_cobros where venta_id = v.id
) c
left join public.devoluciones_mostrador d on d.venta_id = v.id
left join public.acumulado_devolucion_erp a on a.venta_id=v.id;

create or replace view public.ventas_demo_ruc_erp with (security_barrier = true) as
select v.id, v.numero, v.cliente, v.documento, v.placa, v.visita_id, v.registrada,
  v.subtotal, v.igv, v.total,
  case when v.anulada is null then v.total - c.cobrado - coalesce(a.total_ajuste-a.reembolso,0) else 0 end as saldo,
  v.anulada,
  exists (
    select 1 from public.cpe_ventas_erp e
    where e.venta_id = v.id and e.ambiente = 'produccion' and e.estado = 'aceptado'
  ) and not exists (
    select 1 from public.notas_credito_erp n
    where n.venta_id = v.id and n.ambiente = 'produccion' and n.estado = 'aceptado'
  ) as fiscal,
  coalesce(a.total_ajuste,0) as ajuste_parcial,v.total-coalesce(a.total_ajuste,0) as total_neto
from public.ventas_taller v
left join public.acumulado_devolucion_erp a on a.venta_id=v.id
cross join lateral (
  select coalesce(sum(k.importe), 0) as cobrado
  from public.ventas_taller_cobros k where k.venta_id = v.id
) c
where (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja');

create or replace function public.dashboard_erp(p_vista text, p_anio integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_ahora timestamp := now() at time zone 'America/Lima';
  v_actual integer := extract(year from v_ahora)::integer;
  v_hoy timestamptz := date_trunc('day', v_ahora) at time zone 'America/Lima';
  v_ruc boolean := p_vista = 'ruc';
  v_desde timestamptz;
  v_hasta timestamptz;
  v_desde_ant timestamptz;
  v_hasta_ant timestamptz;
  v_mes_final timestamp;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_vista, '') not in ('demo', 'ruc') or p_anio is null or p_anio not between 2000 and v_actual then
    raise exception 'Vista o año inválido' using errcode = '22023';
  end if;

  v_desde := make_timestamp(p_anio, 1, 1, 0, 0, 0) at time zone 'America/Lima';
  v_desde_ant := make_timestamp(p_anio - 1, 1, 1, 0, 0, 0) at time zone 'America/Lima';
  if p_anio = v_actual then
    v_hasta := now();
    v_hasta_ant := (v_ahora - interval '1 year') at time zone 'America/Lima';
    v_mes_final := date_trunc('month', v_ahora);
  else
    v_hasta := make_timestamp(p_anio + 1, 1, 1, 0, 0, 0) at time zone 'America/Lima';
    v_hasta_ant := v_desde;
    v_mes_final := make_timestamp(p_anio, 12, 1, 0, 0, 0);
  end if;

  return (
    with ventas as (
      select v.id, v.total-coalesce(a.total_ajuste,0) as total, v.registrada,
        exists (
          select 1 from public.cpe_ventas_erp c
          where c.venta_id = v.id and c.ambiente = 'produccion' and c.estado = 'aceptado'
        ) and not exists (
          select 1 from public.notas_credito_erp n
          where n.venta_id = v.id and n.ambiente = 'produccion' and n.estado = 'aceptado'
        ) as fiscal
      from public.ventas_taller v
      left join public.acumulado_devolucion_erp a on a.venta_id=v.id
      where v.anulada is null
    ),
    vigentes as (
      select * from ventas where not v_ruc or fiscal
    ),
    compras as (
      select c.total, c.recibida_en from public.compras_erp c where c.recibida_en is not null
    ),
    meses as (
      select generate_series(v_mes_final - interval '11 months', v_mes_final, interval '1 month') as mes
    ),
    serie as (
      select to_char(m.mes, 'YYYY-MM') as mes,
        coalesce((select sum(total) from vigentes
          where registrada >= m.mes at time zone 'America/Lima'
            and registrada < (m.mes + interval '1 month') at time zone 'America/Lima'), 0) as ventas,
        coalesce((select sum(total) from compras
          where recibida_en >= m.mes at time zone 'America/Lima'
            and recibida_en < (m.mes + interval '1 month') at time zone 'America/Lima'), 0) as compras
      from meses m
    ),
    top as (
      select coalesce(p.nombre, i.descripcion) as nombre, i.tipo,
        sum(i.cantidad-coalesce(l.cantidad_mil::numeric/1000,0)) as cantidad, sum(i.subtotal-coalesce(l.base_cent::numeric/100,0)) as base
      from public.ventas_taller_items i
      join vigentes v on v.id = i.venta_id
      left join privado.acumulado_linea_devolucion_erp l on l.linea_id=i.id
      left join public.productos p on p.legacy_id = i.producto_id
      where v.registrada >= v_desde and v.registrada < v_hasta
      group by coalesce(p.nombre, i.descripcion), i.tipo
      order by cantidad desc, base desc, 1
      limit 10
    ),
    cpe as (
      select c.estado, count(*) as cantidad, coalesce(sum(v.total), 0) as importe
      from public.cpe_ventas_erp c join public.ventas_taller v on v.id = c.venta_id
      where c.ambiente = 'produccion'
        and c.fecha_emision >= make_date(p_anio, 1, 1) and c.fecha_emision < make_date(p_anio + 1, 1, 1)
      group by c.estado
    ),
    caja as (
      select coalesce(sum(r.efectivo_esperado), 0) as efectivo, count(*) as turnos
      from public.resumen_turnos_caja r where r.cerrada is null
    ),
    cobros_hoy as (
      select c.medio, sum(c.importe) as importe from public.ventas_taller_cobros c
      join vigentes v on v.id = c.venta_id
      where c.registrado >= v_hoy
      group by c.medio
    ),
    anios as (
      select v_actual as anio
      union select extract(year from registrada at time zone 'America/Lima')::integer from public.ventas_taller
      union select extract(year from recibida_en at time zone 'America/Lima')::integer from compras
    )
    select jsonb_build_object(
      'vista', p_vista,
      'anio', p_anio,
      'anio_en_curso', p_anio = v_actual,
      'anios', (select jsonb_agg(anio order by anio desc) from anios where anio between 2000 and v_actual),
      'generado', now(),
      'regimen_tributario', (select regimen_tributario from public.empresa where legacy_id = 'config-empresa'),
      'ruc', (select ruc from public.empresa where legacy_id = 'config-empresa'),
      'ventas_anio', coalesce((select sum(total) from vigentes where registrada >= v_desde and registrada < v_hasta), 0),
      'ventas_cantidad_anio', (select count(*) from vigentes where registrada >= v_desde and registrada < v_hasta),
      'ventas_anio_anterior', coalesce((select sum(total) from vigentes where registrada >= v_desde_ant and registrada < v_hasta_ant), 0),
      'ventas_totales_anio', coalesce((select sum(total) from ventas where registrada >= v_desde and registrada < v_hasta), 0),
      'ventas_fiscales_anio', coalesce((select sum(total) from ventas where fiscal and registrada >= v_desde and registrada < v_hasta), 0),
      'ventas_hoy', coalesce((select sum(total) from vigentes where registrada >= v_hoy), 0),
      'compras_anio', coalesce((select sum(total) from compras where recibida_en >= v_desde and recibida_en < v_hasta), 0),
      'compras_cantidad_anio', (select count(*) from compras where recibida_en >= v_desde and recibida_en < v_hasta),
      'compras_anio_anterior', coalesce((select sum(total) from compras where recibida_en >= v_desde_ant and recibida_en < v_hasta_ant), 0),
      'cxp_pendiente', coalesce((select sum(saldo) from public.resumen_cxp_erp),0)
        + coalesce((select sum(saldo) from public.resumen_cxp_manual_erp),0),
      'cxp_compras',coalesce((select sum(saldo) from public.resumen_cxp_erp),0),
      'cxp_manual',coalesce((select sum(saldo) from public.resumen_cxp_manual_erp),0),
      'cxp_saldo_favor',coalesce((select sum(saldo_favor) from public.resumen_cxp_erp),0),
      'productos_activos', (select count(*) from public.productos where activo and tipo = 'almacenable'),
      'servicios_activos', (select count(*) from public.productos where activo and tipo = 'servicio'),
      'caja_efectivo', (select efectivo from caja),
      'caja_turnos_abiertos', (select turnos from caja),
      'reembolsos_parciales_hoy', coalesce((select sum(a.reembolso) from public.ajustes_devolucion_parcial_erp a join vigentes v on v.id=a.venta_id where a.registrada>=v_hoy),0),
      'cxc_pendiente', coalesce((select sum(r.saldo) from public.resumen_ventas_taller r join vigentes v on v.id=r.id),0),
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

create or replace function public.reportes_ventas_gerencia(p_vista text, p_periodo text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_desde date;
  v_hasta date;
  v_resultado jsonb;
begin
  if auth.uid() is null or privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_vista is null or p_vista not in ('demo','ruc')
    or p_periodo is null or p_periodo !~ '^(20[0-9]{2}|2100)-(0[1-9]|1[0-2])$'
    or p_periodo > to_char(now() at time zone 'America/Lima','YYYY-MM') then
    raise exception 'Selecciona una vista y un periodo válido' using errcode = '22023';
  end if;
  v_desde := (p_periodo || '-01')::date;
  v_hasta := (v_desde + interval '1 month')::date;

  with ventas as (
    select v.id, v.numero, v.cliente, v.subtotal-coalesce(a.base_ajuste,0) as subtotal, v.igv-coalesce(a.igv_ajuste,0) as igv, v.total-coalesce(a.total_ajuste,0) as total,
      coalesce(v.cliente_mostrador_id, vi.cliente_id) as cliente_id
    from public.ventas_taller v
    join public.ventas_demo_ruc_erp d on d.id=v.id
    left join public.acumulado_devolucion_erp a on a.venta_id=v.id
    left join public.visitas vi on vi.id=v.visita_id
    where v.anulada is null
      and v.registrada >= (v_desde::timestamp at time zone 'America/Lima')
      and v.registrada < (v_hasta::timestamp at time zone 'America/Lima')
      and (p_vista='demo' or d.fiscal)
  ), clientes as (
    select coalesce(v.cliente_id, case when v.cliente_id is null then v.id end)::text as clave,
      case when v.cliente_id is null then min(v.cliente) || ' (NV-' || min(v.numero) || ')'
        else coalesce(min(c.nombre),min(v.cliente)) end as nombre,
      count(*) as ventas, sum(v.total) as total
    from ventas v left join public.clientes c on c.id=v.cliente_id
    group by v.cliente_id, case when v.cliente_id is null then v.id end
  ), lineas as (
    select i.venta_id, i.tipo, i.descripcion, i.subtotal-coalesce(l.base_cent::numeric/100,0) as subtotal
    from public.ventas_taller_items i join ventas v on v.id=i.venta_id
    left join privado.acumulado_linea_devolucion_erp l on l.linea_id=i.id
  ), articulos as (
    select l.tipo,l.descripcion as nombre,count(distinct l.venta_id) as ventas,
      count(*) as lineas, sum(l.subtotal) as base
    from lineas l group by l.tipo,l.descripcion
  ), diferencias as (
    select v.id, v.subtotal-coalesce(sum(l.subtotal),0) as diferencia
    from ventas v left join lineas l on l.venta_id=v.id
    group by v.id,v.subtotal
  )
  select jsonb_build_object(
    'vista',p_vista,'periodo',p_periodo,
    'ventas',(select count(*) from ventas),
    'total',coalesce((select sum(total) from ventas),0),
    'base_cabeceras',coalesce((select sum(subtotal) from ventas),0),
    'base_lineas',coalesce((select sum(subtotal) from lineas),0),
    'ventas_con_diferencia',(select count(*) from diferencias where diferencia<>0),
    'total_clientes',(select count(*) from clientes),
    'total_articulos',(select count(*) from articulos),
    'clientes',coalesce((select jsonb_agg(to_jsonb(c) order by c.total desc,c.clave)
      from (select * from clientes order by total desc,clave limit 1000) c),'[]'::jsonb),
    'articulos',coalesce((select jsonb_agg(to_jsonb(a) order by a.base desc,a.tipo,a.nombre)
      from (select * from articulos order by base desc,tipo,nombre limit 1000) a),'[]'::jsonb)
  ) into v_resultado;
  return v_resultado;
end $$;

create or replace view public.costos_recuperados_devolucion_erp with (security_barrier=true) as
select d.venta_id,sum(l.base_cent)::numeric/100 as base_ajuste,
  coalesce(sum(m.costo_total),0)::numeric(12,2) as costo_recuperado
from privado.devoluciones_parciales_erp d
join privado.devoluciones_parciales_lineas_erp l on l.devolucion_id=d.id
left join public.movimientos_stock_erp m on m.id=l.movimiento_id
where (select privado.rol_sistema())='admin'
group by d.venta_id;

create or replace function public.solicitudes_devolucion_parcial_erp(p_venta uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or coalesce(privado.rol_sistema(),'') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('propuesta',s.propuesta,'motivo',s.motivo,'registrada',s.registrada,'ejecutada',d.registrada,
    'otra_ejecutada',exists(select 1 from privado.devoluciones_parciales_erp x where x.venta_id=s.venta_id and x.id<>s.id and x.registrada>=s.registrada))
    order by s.registrada desc,s.id) from
    (select * from privado.solicitudes_devolucion_parcial_erp where venta_id=p_venta
      order by registrada desc,id limit 100) s left join privado.devoluciones_parciales_erp d on d.id=s.id),'[]'::jsonb);
end $$;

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
      ('20261207101900','devoluciones_parciales_sucesivas');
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
