-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261211180000_reembolso_parcial_banco.sql … 20261211180000_reembolso_parcial_banco.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='privado' and p.proname='contexto_devolucion_taller_consolidado' and strpos(p.prosrc,'origen.lista')>0)) then
    raise exception 'Falta una migración anterior (20261211174000_devolucion_taller_multi_origen). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.confirmar_devolucion_parcial_banco_erp(uuid,uuid,text,boolean)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261211180000_reembolso_parcial_banco.sql
-- ---------------------------------------------------------------------

-- PT-09.2: registrar reembolso externo confirmado de mostrador, un único cobro electrónico PEN.
-- No ejecuta transferencias ni pagos; movimiento bancario vinculado al ingreso original.
-- Interruptor independiente apagado; pagos mixtos, USD, adelantos, taller y CPE quedan fuera.
alter table privado.control_devoluciones_parciales_erp add column banco_habilitado boolean not null default false;
alter table privado.devoluciones_parciales_erp
 add column movimiento_banco_id uuid unique references public.movimientos_bancarios(id),
 add column ingreso_banco_id uuid references public.movimientos_bancarios(id);
do $$
declare n text;
begin
 select conname into strict n from pg_constraint
 where conrelid='privado.devoluciones_parciales_erp'::regclass and contype='c'
   and strpos(pg_get_constraintdef(oid),'movimiento_caja_id')>0;
 execute format('alter table privado.devoluciones_parciales_erp drop constraint %I',n);
end $$;
alter table privado.devoluciones_parciales_erp add constraint reembolso_parcial_medio check(
 (reembolso_cent=0 and num_nonnulls(movimiento_caja_id,movimiento_banco_id,ingreso_banco_id)=0)
 or (reembolso_cent>0 and movimiento_caja_id is not null and movimiento_banco_id is null and ingreso_banco_id is null)
 or (reembolso_cent>0 and movimiento_caja_id is null and movimiento_banco_id is not null and ingreso_banco_id is not null
   and movimiento_banco_id<>ingreso_banco_id));

create function privado.origen_reembolso_parcial_banco(p_venta uuid,p_cent bigint) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare c public.ventas_taller_cobros; m public.movimientos_bancarios; cuenta public.cuentas_bancarias;
begin
 if privado.rol_sistema() is distinct from 'admin' or p_cent is null or p_cent<=0 then return null; end if;
 if not coalesce((select banco_habilitado from privado.control_devoluciones_parciales_erp where unico),false)
   or not exists(select 1 from public.ventas_taller v where id=p_venta and v.visita_id is null
     and v.solicitud_mostrador is not null and v.anulada is null and v.moneda='PEN')
   or exists(select 1 from public.cpe_ventas_erp where venta_id=p_venta)
   or exists(select 1 from public.notas_credito_erp where venta_id=p_venta)
   or (select count(*) from public.ventas_taller_cobros where venta_id=p_venta)<>1 then return null; end if;
 select * into c from public.ventas_taller_cobros where venta_id=p_venta;
 if c.medio not in ('transferencia','tarjeta','yape','plin') or c.moneda<>'PEN' or c.adelanto_id is not null
   or p_cent>c.importe*100-coalesce((select sum(importe_cent) from privado.devoluciones_parciales_cobros_erp where cobro_id=c.id),0) then return null; end if;
 select * into m from public.movimientos_bancarios where cobro_id=c.id and tipo='cobro' and anulado is null;
 if not found or m.importe<>c.importe then return null; end if;
 select * into cuenta from public.cuentas_bancarias where id=m.cuenta_id and activa and moneda='PEN';
 if not found or cuenta.fecha_saldo_inicial>privado.hoy_lima() then return null; end if;
 return jsonb_build_object('cobro',c.id,'ingreso',m.id,'cuenta',cuenta.id,'nombre',cuenta.nombre,'medio',c.medio);
end $$;
revoke all on function privado.origen_reembolso_parcial_banco(uuid,bigint) from public,anon,authenticated,service_role;

-- No permitir anular el egreso o su ingreso original por la ruta de movimientos manuales.
create function privado.proteger_reembolso_parcial_banco() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from privado.devoluciones_parciales_erp d
   where old.id in (d.movimiento_banco_id,d.ingreso_banco_id)) then
  raise exception 'Movimiento vinculado a devolución parcial: requiere conciliación' using errcode='22023';
 end if;
 return new;
end $$;
revoke all on function privado.proteger_reembolso_parcial_banco() from public,anon,authenticated,service_role;
create trigger proteger_reembolso_parcial_banco before update of anulado on public.movimientos_bancarios
 for each row when (old.anulado is distinct from new.anulado) execute function privado.proteger_reembolso_parcial_banco();

create function privado.ejecutar_devolucion_parcial_erp(p_id uuid,p_operacion text)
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
  v_banco jsonb;
  v_mov_banco uuid;
  v_ingreso_banco uuid;
  v_operacion text:=nullif(upper(btrim(coalesce(p_operacion,''))),'');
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
    if (d.movimiento_banco_id is null and v_operacion is not null) or
       (d.movimiento_banco_id is not null and v_operacion is distinct from (select operacion from public.movimientos_bancarios where id=d.movimiento_banco_id)) then
      raise exception 'La devolución ya fue registrada con otra referencia' using errcode='22023';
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
  if coalesce((v_ctx->>'taller')::boolean,false) then
    perform 1 from privado.control_devoluciones_parciales_erp where unico and taller_habilitado for share;
    if not found then raise exception 'Devolución del taller deshabilitada hasta aprobación contable' using errcode='22023'; end if;
  end if;
  v_prop:=s.propuesta;
  if (v_prop->>'total')::bigint<=0 or (v_prop->>'neto_nuevo')::bigint<0
     or ((v_prop->>'neto_nuevo')::bigint=0 and (
       not exists(select 1 from privado.devoluciones_parciales_erp where venta_id=s.venta_id)
       or exists(select 1 from jsonb_array_elements(v_ctx->'lineas') l
         where (l->>'cantidad')::bigint-(l->>'devuelta')::bigint <>
           coalesce((select (p->>'cantidad')::bigint from jsonb_array_elements(v_prop->'partidas') p
             where p->>'linea_id'=l->>'id'),0))
     )) then
    raise exception 'Usa el flujo de devolución total o una propuesta de importe positivo' using errcode='22023';
  end if;
  v_reembolso:=(v_prop->>'reembolso')::bigint;
  if v_operacion is not null then
    if v_operacion !~ '^[A-Z0-9][A-Z0-9-]{2,79}
    perform privado.bloquear_caja(v_actor);
    select id into v_turno from public.caja_turnos where operador_id=v_actor and cerrada is null;
    if not found then raise exception 'Abre un turno de caja para devolver efectivo' using errcode='22023'; end if;
    v_caja:=public.registrar_movimiento_caja(gen_random_uuid(),v_turno,'retiro',
      round(v_reembolso::numeric/100,2),'Devolución parcial NV-'||v_numero);
  end if;

  perform pg_advisory_xact_lock_shared(202611300002);
  if coalesce((v_ctx->>'taller')::boolean,false) then
    perform 1 from public.productos p where p.legacy_id in (select l->>'producto' from jsonb_array_elements(v_ctx->'lineas') l)
      order by p.legacy_id collate "C" for no key update;
    if public.contexto_devolucion_parcial_erp(s.venta_id) is distinct from v_ctx then
      raise exception 'El origen físico cambió; genera otra propuesta' using errcode='22023';
    end if;
  end if;

  insert into privado.devoluciones_parciales_erp(id,venta_id,operador_id,base_cent,igv_cent,reembolso_cent,
    reduccion_deuda_cent,movimiento_caja_id,movimiento_banco_id,ingreso_banco_id)
    values(p_id,s.venta_id,v_actor,(v_prop->>'base')::bigint,(v_prop->>'igv')::bigint,v_reembolso,
      (v_prop->>'reduccion_deuda')::bigint,v_caja,v_mov_banco,v_ingreso_banco);

  -- Mismo orden de bloqueo que el kardex, y vinculación al movimiento original.
  perform pg_advisory_xact_lock_shared(202611300002);
  for v_partida in select p.value from jsonb_array_elements(v_prop->'partidas') p
    join public.ventas_taller_items i on i.id=(p.value->>'linea_id')::uuid
    order by i.producto_id collate "C",i.almacen collate "C",i.orden loop
    select * into strict v_linea from public.ventas_taller_items where id=(v_partida->>'linea_id')::uuid
      and venta_id=s.venta_id;
    if coalesce((v_ctx->>'taller')::boolean,false) then
      v_mov:=null; v_origen:=null;
      if v_linea.tipo='servicio' then
        if (v_partida->>'devolver_stock')::boolean or v_partida->>'origen_id' is not null then
          raise exception 'Un servicio no repone stock' using errcode='22023';
        end if;
      else
        if not exists(select 1 from jsonb_array_elements(v_ctx->'lineas') l
          cross join lateral jsonb_array_elements(l->'origenes') o
          where l->>'id'=v_linea.id::text and o->>'id'=v_partida->>'origen_id'
            and (o->>'disponible')::bigint>=(v_partida->>'cantidad')::bigint) then
          raise exception 'Origen ajeno o cantidad superior a su disponibilidad' using errcode='22023';
        end if;
        select * into strict v_origen from public.movimientos_stock_erp where id=(v_partida->>'origen_id')::uuid
          and referencia=(v_ctx->>'orden')::uuid and tipo='consumo' and variacion<0;
        perform 1 from public.productos where legacy_id=v_origen.producto_id for no key update;
        select * into strict v_origen from public.movimientos_stock_erp where id=v_origen.id for share;
        if v_origen.costo_unitario is null or exists(select 1 from public.movimientos_stock_erp m where m.origen_id=v_origen.id and m.tipo='devolucion'
          and not exists(select 1 from privado.devoluciones_parciales_lineas_erp dl
            join privado.devoluciones_parciales_erp dv on dv.id=dl.devolucion_id
            where dl.movimiento_id=m.id and dl.origen_id=v_origen.id and dl.linea_id=v_linea.id
              and dv.venta_id=s.venta_id and m.referencia=s.venta_id
              and m.variacion=dl.cantidad_mil::numeric/1000))
          or (v_partida->>'cantidad')::bigint+coalesce((select sum(dl.cantidad_mil)
            from privado.devoluciones_parciales_lineas_erp dl where dl.linea_id=v_linea.id),0)>v_linea.cantidad*1000 then
          raise exception 'Origen del taller ya revertido o sin costo' using errcode='22023';
        end if;
        if (v_partida->>'devolver_stock')::boolean then
          v_mov:=privado.registrar_movimiento_stock_erp(v_origen.producto_id,v_origen.almacen,
            round((v_partida->>'cantidad')::numeric/1000,3),'devolucion',s.venta_id,null,v_origen.id);
          -- Un retorno redondeado no puede recuperar más valor que el costo neto original.
          if (select coalesce(sum(m.costo_total),0) from public.movimientos_stock_erp m
            where m.origen_id=v_origen.id and m.tipo='devolucion') >
            v_origen.costo_total-(select coalesce(sum(m.costo_total),0) from public.movimientos_stock_erp m
              where m.origen_id=v_origen.id and m.tipo='consumo' and m.variacion>0) then
            raise exception 'El costo recuperado excede el costo neto del consumo; requiere conciliación' using errcode='22023';
          end if;
        end if;
      end if;
    else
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
  for v_cobro in select * from public.ventas_taller_cobros where venta_id=s.venta_id and (medio='efectivo' and v_banco is null or id=(v_banco->>'cobro')::uuid)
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

 then raise exception 'Referencia bancaria inválida' using errcode='22023'; end if;
    perform 1 from privado.control_devoluciones_parciales_erp where unico and banco_habilitado for share;
    if not found then raise exception 'Reembolso bancario deshabilitado hasta aprobación contable' using errcode='22023'; end if;
    v_banco:=privado.origen_reembolso_parcial_banco(s.venta_id,v_reembolso);
    if v_banco is null then raise exception 'Reembolso no efectivo requiere conciliación por medio de pago' using errcode='22023'; end if;
    perform privado.bloquear_cuenta_bancaria((v_banco->>'cuenta')::uuid);
    perform 1 from public.cuentas_bancarias where id=(v_banco->>'cuenta')::uuid for share;
    perform 1 from public.movimientos_bancarios where id=(v_banco->>'ingreso')::uuid for update;
    if privado.origen_reembolso_parcial_banco(s.venta_id,v_reembolso) is distinct from v_banco then
      raise exception 'Cambió la conciliación del cobro original' using errcode='22023';
    end if;
    if exists(select 1 from public.movimientos_bancarios where cuenta_id=(v_banco->>'cuenta')::uuid
       and upper(btrim(operacion))=v_operacion) then
      raise exception 'La referencia bancaria ya está registrada; concilia antes de continuar' using errcode='22023';
    end if;
    v_ingreso_banco:=(v_banco->>'ingreso')::uuid;
    v_mov_banco:=privado.insertar_movimiento_bancario(gen_random_uuid(),(v_banco->>'cuenta')::uuid,
      privado.hoy_lima(),'egreso',round(v_reembolso::numeric/100,2),'Reembolso parcial NV-'||v_numero,
      v_operacion,null,null,null,null,null);
  elsif v_reembolso>0 then
    if exists(select 1 from public.ventas_taller_cobros where venta_id=s.venta_id and medio<>'efectivo') then
      raise exception 'Reembolso no efectivo requiere conciliación por medio de pago' using errcode='22023';
    end if;
    perform privado.bloquear_caja(v_actor);
    select id into v_turno from public.caja_turnos where operador_id=v_actor and cerrada is null;
    if not found then raise exception 'Abre un turno de caja para devolver efectivo' using errcode='22023'; end if;
    v_caja:=public.registrar_movimiento_caja(gen_random_uuid(),v_turno,'retiro',
      round(v_reembolso::numeric/100,2),'Devolución parcial NV-'||v_numero);
  end if;

  perform pg_advisory_xact_lock_shared(202611300002);
  if coalesce((v_ctx->>'taller')::boolean,false) then
    perform 1 from public.productos p where p.legacy_id in (select l->>'producto' from jsonb_array_elements(v_ctx->'lineas') l)
      order by p.legacy_id collate "C" for no key update;
    if public.contexto_devolucion_parcial_erp(s.venta_id) is distinct from v_ctx then
      raise exception 'El origen físico cambió; genera otra propuesta' using errcode='22023';
    end if;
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
    if coalesce((v_ctx->>'taller')::boolean,false) then
      v_mov:=null; v_origen:=null;
      if v_linea.tipo='servicio' then
        if (v_partida->>'devolver_stock')::boolean or v_partida->>'origen_id' is not null then
          raise exception 'Un servicio no repone stock' using errcode='22023';
        end if;
      else
        if not exists(select 1 from jsonb_array_elements(v_ctx->'lineas') l
          cross join lateral jsonb_array_elements(l->'origenes') o
          where l->>'id'=v_linea.id::text and o->>'id'=v_partida->>'origen_id'
            and (o->>'disponible')::bigint>=(v_partida->>'cantidad')::bigint) then
          raise exception 'Origen ajeno o cantidad superior a su disponibilidad' using errcode='22023';
        end if;
        select * into strict v_origen from public.movimientos_stock_erp where id=(v_partida->>'origen_id')::uuid
          and referencia=(v_ctx->>'orden')::uuid and tipo='consumo' and variacion<0;
        perform 1 from public.productos where legacy_id=v_origen.producto_id for no key update;
        select * into strict v_origen from public.movimientos_stock_erp where id=v_origen.id for share;
        if v_origen.costo_unitario is null or exists(select 1 from public.movimientos_stock_erp m where m.origen_id=v_origen.id and m.tipo='devolucion'
          and not exists(select 1 from privado.devoluciones_parciales_lineas_erp dl
            join privado.devoluciones_parciales_erp dv on dv.id=dl.devolucion_id
            where dl.movimiento_id=m.id and dl.origen_id=v_origen.id and dl.linea_id=v_linea.id
              and dv.venta_id=s.venta_id and m.referencia=s.venta_id
              and m.variacion=dl.cantidad_mil::numeric/1000))
          or (v_partida->>'cantidad')::bigint+coalesce((select sum(dl.cantidad_mil)
            from privado.devoluciones_parciales_lineas_erp dl where dl.linea_id=v_linea.id),0)>v_linea.cantidad*1000 then
          raise exception 'Origen del taller ya revertido o sin costo' using errcode='22023';
        end if;
        if (v_partida->>'devolver_stock')::boolean then
          v_mov:=privado.registrar_movimiento_stock_erp(v_origen.producto_id,v_origen.almacen,
            round((v_partida->>'cantidad')::numeric/1000,3),'devolucion',s.venta_id,null,v_origen.id);
          -- Un retorno redondeado no puede recuperar más valor que el costo neto original.
          if (select coalesce(sum(m.costo_total),0) from public.movimientos_stock_erp m
            where m.origen_id=v_origen.id and m.tipo='devolucion') >
            v_origen.costo_total-(select coalesce(sum(m.costo_total),0) from public.movimientos_stock_erp m
              where m.origen_id=v_origen.id and m.tipo='consumo' and m.variacion>0) then
            raise exception 'El costo recuperado excede el costo neto del consumo; requiere conciliación' using errcode='22023';
          end if;
        end if;
      end if;
    else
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


revoke all on function privado.ejecutar_devolucion_parcial_erp(uuid,text) from public,anon,authenticated,service_role;
create or replace function privado.ejecutar_devolucion_parcial_erp(p_id uuid) returns uuid
language sql security definer set search_path='' as $$
 select privado.ejecutar_devolucion_parcial_erp(p_id,null::text)
$$;
revoke all on function privado.ejecutar_devolucion_parcial_erp(uuid) from public,anon,authenticated,service_role;
create function public.confirmar_devolucion_parcial_banco_erp(p_id uuid,p_venta uuid,p_operacion text,p_confirmacion boolean)
returns uuid language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or privado.rol_sistema() is distinct from 'admin' then
  raise exception 'Acceso denegado' using errcode='42501';
 end if;
 if p_confirmacion is distinct from true or coalesce(upper(btrim(p_operacion)),'') !~ '^[A-Z0-9][A-Z0-9-]{2,79}$' then
  raise exception 'Confirma el reembolso externo y su referencia' using errcode='22023';
 end if;
 if not exists(select 1 from privado.solicitudes_devolucion_parcial_erp where id=p_id and venta_id=p_venta) then
  raise exception 'Propuesta no encontrada en esta venta' using errcode='22023';
 end if;
 perform 1 from privado.control_devoluciones_parciales_erp where unico and habilitado and banco_habilitado for share;
 if not found then raise exception 'Reembolso bancario deshabilitado hasta aprobación contable' using errcode='22023'; end if;
 return privado.ejecutar_devolucion_parcial_erp(p_id,p_operacion);
end $$;
revoke all on function public.confirmar_devolucion_parcial_banco_erp(uuid,uuid,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.confirmar_devolucion_parcial_banco_erp(uuid,uuid,text,boolean) to authenticated;

create or replace function public.solicitudes_devolucion_parcial_erp(p_venta uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_ctx jsonb;
  v_error text;
  v_no_efectivo boolean;
begin
  if auth.uid() is null or coalesce(privado.rol_sistema(),'') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  begin
    v_ctx:=public.contexto_devolucion_parcial_erp(p_venta);
  exception when sqlstate '22023' then
    v_error:=sqlerrm;
  end;
  select exists(select 1 from public.ventas_taller_cobros c
    where c.venta_id=p_venta and c.medio<>'efectivo') into v_no_efectivo;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'propuesta',s.propuesta,'motivo',s.motivo,'registrada',s.registrada,
      'ejecutada',d.registrada,
      'banco',case when d.id is null and v_error is null and v_ctx=s.contexto and v_no_efectivo then privado.origen_reembolso_parcial_banco(p_venta,(s.propuesta->>'reembolso')::bigint) end,
      'otra_ejecutada',exists(select 1 from privado.devoluciones_parciales_erp x
        where x.venta_id=s.venta_id and x.id<>s.id and x.registrada>=s.registrada),
      'motivo_bloqueo',case
        when d.id is not null then null
        when v_error is not null then v_error
        when v_ctx is distinct from s.contexto then 'La venta cambió: genera una nueva propuesta'
        when (v_ctx->>'requiere_revision_fiscal')::boolean then 'Requiere nota de crédito parcial antes de ejecutar'
        when (s.propuesta->>'reembolso')::bigint>0 and v_no_efectivo and privado.origen_reembolso_parcial_banco(p_venta,(s.propuesta->>'reembolso')::bigint) is null then 'Reembolso no efectivo requiere conciliación por medio de pago'
        else null end
      ) order by s.registrada desc,s.id)
    from (select * from privado.solicitudes_devolucion_parcial_erp
      where venta_id=p_venta order by registrada desc,id limit 100) s
    left join privado.devoluciones_parciales_erp d on d.id=s.id
  ),'[]'::jsonb);
end $$;
revoke all on function public.solicitudes_devolucion_parcial_erp(uuid) from public, anon, authenticated, service_role;
grant execute on function public.solicitudes_devolucion_parcial_erp(uuid) to authenticated;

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
      ('20261211180000','reembolso_parcial_banco');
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
