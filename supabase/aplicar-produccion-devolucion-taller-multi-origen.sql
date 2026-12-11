-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261211174000_devolucion_taller_multi_origen.sql … 20261211174000_devolucion_taller_multi_origen.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='privado' and p.proname='contexto_devolucion_taller_consolidado' and strpos(p.prosrc,'a.base_cent<>round')>0)) then
    raise exception 'Falta una migración anterior (20261211172000_devoluciones_sucesivas_taller). Aplica primero las migraciones previas.';
  end if;
  if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='privado' and p.proname='contexto_devolucion_taller_consolidado' and strpos(p.prosrc,'origen.lista')>0) then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261211174000_devolucion_taller_multi_origen.sql
-- ---------------------------------------------------------------------

-- PT-09.2: selección explícita de origen de consumo en devoluciones de taller.
-- Un origen por línea y propuesta. Varias propuestas para distintos orígenes.
-- El límite comercial incluye ajustes sin reposición; no altera OT ni acta.
create or replace function privado.contexto_devolucion_taller_consolidado(p_venta uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v public.ventas_taller; t jsonb; lineas jsonb; b numeric; impuesto numeric; cobrado numeric; devuelto numeric; reembolsado numeric;
begin
 if privado.rol_sistema() is distinct from 'admin' then
   raise exception 'Solo administración prepara devoluciones del taller' using errcode='22023';
 end if;
 select * into v from public.ventas_taller where id=p_venta;
 if not found or v.anulada is not null or v.moneda<>'PEN' or v.visita_id is null
    or not exists(select 1 from public.visitas x where x.id=v.visita_id and x.estado='entregado' and x.salida is not null) then
   raise exception 'Requiere venta de taller entregada vigente en soles' using errcode='22023';
 end if;
 if exists(select 1 from public.devoluciones_mostrador d where d.venta_id=v.id)
    or exists(select 1 from public.cpe_ventas_erp c where c.venta_id=v.id)
    or exists(select 1 from public.notas_credito_erp n where n.venta_id=v.id)
    or exists(select 1 from public.ventas_taller_cobros c where c.venta_id=v.id and (c.moneda<>'PEN' or c.adelanto_id is not null or c.medio<>'efectivo')) then
   raise exception 'Taller: requiere venta sin CPE, adelantos ni cobros no efectivos' using errcode='22023';
 end if;
 t:=public.trazabilidad_devolucion_taller_erp(p_venta);
 if t is null or t->>'estado' is distinct from 'revisada' or jsonb_array_length(t->'lineas') not between 1 and 100
    or exists(select 1 from jsonb_array_elements(t->'lineas') l where l->>'estado' not in ('sin_stock','conciliado')
      or (l->>'tipo'='repuesto' and (select count(*) from jsonb_array_elements(l->'origenes') o where (o->>'neta')::numeric>0) not between 1 and 100)
      or exists(select 1 from jsonb_array_elements(l->'origenes') o where
        (o->>'neta')::numeric*1000<>trunc((o->>'neta')::numeric*1000)
        or (o->>'neta')::numeric*1000<coalesce((
          select sum(dl.cantidad_mil) from privado.devoluciones_parciales_lineas_erp dl
          where dl.linea_id=(l->>'id')::uuid and dl.origen_id=(o->>'movimiento')::uuid),0)))
    or exists(select 1 from public.movimientos_stock_erp m where m.referencia=v.id and
      (m.tipo='venta' or (m.tipo='devolucion' and not exists(
         select 1 from privado.devoluciones_parciales_lineas_erp dl
         join privado.devoluciones_parciales_erp dv on dv.id=dl.devolucion_id
         where dl.movimiento_id=m.id and dv.venta_id=v.id))))
    or exists(select 1 from privado.devoluciones_parciales_erp dv
      join privado.devoluciones_parciales_lineas_erp dl on dl.devolucion_id=dv.id
      where dv.venta_id=v.id and not exists(
        select 1 from jsonb_array_elements(t->'lineas') l
        where (l->>'id')::uuid=dl.linea_id and (
          (l->>'tipo'='servicio' and dl.origen_id is null and dl.movimiento_id is null)
          or (l->>'tipo'='repuesto' and exists(select 1 from jsonb_array_elements(l->'origenes') o
           where (o->>'movimiento')::uuid=dl.origen_id and (o->>'neta')::numeric>0)))))
    or exists(select 1 from public.ventas_taller_items i
      join privado.acumulado_linea_devolucion_erp a on a.linea_id=i.id where i.venta_id=v.id and
       (a.cantidad_mil>i.cantidad*1000 or a.base_cent<>round(i.subtotal*100*a.cantidad_mil/(i.cantidad*1000))
        or a.igv_cent<>round(round(i.subtotal*0.18,2)*100*a.cantidad_mil/(i.cantidad*1000)))) then
   raise exception 'Requiere cierre consolidado y orígenes netos conciliados por repuesto' using errcode='22023';
 end if;
 select sum(i.subtotal),sum(round(i.subtotal*0.18,2)),jsonb_agg(jsonb_build_object(
 'id',i.id,'venta_id',i.venta_id,'tipo',i.tipo,'descripcion',i.descripcion,'cantidad',(i.cantidad*1000)::bigint,
 'base',(i.subtotal*100)::bigint,'igv',(round(i.subtotal*0.18,2)*100)::bigint,
 'devuelta',coalesce(a.cantidad_mil,0),'base_devuelta',coalesce(a.base_cent,0),'igv_devuelto',coalesce(a.igv_cent,0),'producto',l->>'producto',
 'origen_id',case when jsonb_array_length(origen.lista)=1 then origen.lista->0->>'id' end,
 'origenes',origen.lista,'almacen',case when i.tipo='servicio' then 'Sin stock' when jsonb_array_length(origen.lista)=1 then origen.lista->0->>'almacen' else 'Varios orígenes' end) order by i.orden,i.id)
 into b,impuesto,lineas
 from public.ventas_taller_items i join jsonb_array_elements(t->'lineas') l on (l->>'id')::uuid=i.id
 cross join lateral (
 select coalesce(jsonb_agg(jsonb_build_object('id',x->>'movimiento','consumo',x->>'consumo','almacen',x->>'almacen',
 'disponible',((x->>'neta')::numeric*1000)::bigint-coalesce((
   select sum(dl.cantidad_mil) from privado.devoluciones_parciales_lineas_erp dl
   where dl.linea_id=i.id and dl.origen_id=(x->>'movimiento')::uuid),0)) order by x->>'movimiento'),'[]'::jsonb) as lista
 from jsonb_array_elements(l->'origenes') x where (x->>'neta')::numeric>0
 ) origen
 left join privado.acumulado_linea_devolucion_erp a on a.linea_id=i.id
 where i.venta_id=v.id;
 if b is distinct from v.subtotal or impuesto is distinct from v.igv
    or exists(select 1 from public.ventas_taller_items i where i.venta_id=v.id and i.cantidad*1000<>trunc(i.cantidad*1000)) then
   raise exception 'Importes o cantidades de taller no conciliados' using errcode='22023';
 end if;
 select coalesce(sum(importe),0) into cobrado from public.ventas_taller_cobros where venta_id=v.id;
 select coalesce(sum(base_cent+igv_cent),0)/100,coalesce(sum(reembolso_cent),0)/100
 into devuelto,reembolsado from privado.devoluciones_parciales_erp where venta_id=v.id;
 if cobrado-reembolsado<0 or cobrado-reembolsado>v.total-devuelto then raise exception 'Existe un exceso de cobro previo' using errcode='22023'; end if;
 return jsonb_build_object('id',v.id,'base',(b*100)::bigint,'igv',(impuesto*100)::bigint,
 'cobrado',(cobrado*100)::bigint,'reembolsado',(reembolsado*100)::bigint,'anulada',false,'lineas',lineas,
 'requiere_revision_fiscal',false,'taller',true,'taller_habilitado',
 coalesce((select taller_habilitado from privado.control_devoluciones_parciales_erp where unico),false),'orden',t->>'orden');
end $$;
revoke all on function privado.contexto_devolucion_taller_consolidado(uuid) from public,anon,authenticated,service_role;



create or replace function public.guardar_solicitud_devolucion_parcial_erp(p_id uuid,p_venta uuid,p_motivo text,p_lineas jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_actor uuid:=auth.uid();
  v_motivo text:=btrim(coalesce(p_motivo,''));
  v_prev privado.solicitudes_devolucion_parcial_erp;
  v_ctx jsonb;
  v_item jsonb;
  v_linea jsonb;
  v_origen_id text;
  v_opcion jsonb;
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
    if v_linea->>'tipo'='servicio' and (v_item->>'devolver_stock')::boolean then
      raise exception 'Un servicio no repone stock' using errcode='22023';
    end if;
    v_origen_id:=v_linea->>'origen_id';
    if coalesce((v_ctx->>'taller')::boolean,false) and v_linea->>'tipo'='repuesto' then
      v_origen_id:=coalesce(v_item->>'origen_id',v_origen_id);
      if v_origen_id is null then raise exception 'Selecciona el origen exacto del repuesto' using errcode='22023'; end if;
      select x into v_opcion from jsonb_array_elements(v_linea->'origenes') x where x->>'id'=v_origen_id;
      if not found or v_cantidad>(v_opcion->>'disponible')::bigint then
        raise exception 'Origen ajeno o cantidad superior a su disponibilidad' using errcode='22023';
      end if;
    elsif v_item->>'origen_id' is not null and v_item->>'origen_id' is distinct from v_origen_id then
      raise exception 'Origen no corresponde a la línea' using errcode='22023';
    end if;
    v_b:=round((v_linea->>'base')::numeric*(v_cantidad+(v_linea->>'devuelta')::bigint)/(v_linea->>'cantidad')::numeric)-(v_linea->>'base_devuelta')::bigint;
    v_i:=round((v_linea->>'igv')::numeric*(v_cantidad+(v_linea->>'devuelta')::bigint)/(v_linea->>'cantidad')::numeric)-(v_linea->>'igv_devuelto')::bigint;
    v_base:=v_base+v_b; v_igv:=v_igv+v_i;
    v_partidas:=v_partidas||jsonb_build_array(jsonb_build_object(
      'linea_id',v_linea->>'id','cantidad',v_cantidad,'base',v_b,'igv',v_i,'total',v_b+v_i,
      'cantidad_restante',(v_linea->>'cantidad')::bigint-(v_linea->>'devuelta')::bigint-v_cantidad,
      'devolver_stock',(v_item->>'devolver_stock')::boolean,'origen_id',v_origen_id));
  end loop;
  v_total:=v_base+v_igv;
  v_neto:=(v_ctx->>'base')::bigint+(v_ctx->>'igv')::bigint-v_total-coalesce((select sum((l->>'base_devuelta')::bigint+(l->>'igv_devuelto')::bigint) from jsonb_array_elements(v_ctx->'lineas') l),0);
  if v_total<=0 or v_neto<0 or (v_neto=0 and (
    (v_ctx->>'requiere_revision_fiscal')::boolean
    or not exists(select 1 from privado.devoluciones_parciales_erp where venta_id=p_venta)
    or exists(select 1 from jsonb_array_elements(v_ctx->'lineas') l
      where (l->>'cantidad')::bigint-(l->>'devuelta')::bigint <>
       coalesce((select (p->>'cantidad')::bigint from jsonb_array_elements(v_partidas) p
         where p->>'linea_id'=l->>'id'),0))
  )) then raise exception 'No se admite una devolución total por este flujo parcial' using errcode='22023'; end if;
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
      ('20261211174000','devolucion_taller_multi_origen');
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
