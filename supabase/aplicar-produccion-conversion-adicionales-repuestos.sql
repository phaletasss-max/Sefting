-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261207102800_conversion_adicionales_repuestos.sql … 20261207102800_conversion_adicionales_repuestos.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regclass('privado.cierres_adicionales_ot') is not null) then
    raise exception 'Falta una migración anterior (20261207102700_conversion_adicionales_servicios). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.convertir_adicionales_ot_erp(uuid,uuid,jsonb)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207102800_conversion_adicionales_repuestos.sql
-- ---------------------------------------------------------------------

-- PT-24.1: repuestos consumidos en OT, trazabilidad y costo sin segunda salida de almacén.
-- Alcance conservador: una línea realizada por producto, cantidades netas exactas,
-- y base/IGV representables. Casos ambiguos requieren desglose; el interruptor sigue apagado.
alter table privado.cierres_adicionales_lineas_ot add column producto_id text references public.productos(legacy_id);
create unique index cierre_repuesto_realizado_unico on privado.cierres_adicionales_lineas_ot(cierre_id,producto_id)
  where estado='realizada' and producto_id is not null;

create or replace function privado.costear_consumos_venta_erp(p_venta uuid) returns void
language plpgsql set search_path = '' as $$
begin
  if exists(select 1 from privado.cierres_adicionales_ot where venta_id=p_venta) then
    with netos as (
      select c.producto_id,sum(m.costo_total-coalesce((
        select sum(d.costo_total) from public.movimientos_stock_erp d
        where d.origen_id=m.id and d.tipo='consumo' and d.variacion>0
      ),0)) as costo
      from privado.cierres_adicionales_ot h join public.consumos_ot_erp c on c.orden_id=h.orden_id
      join public.movimientos_stock_erp m on m.id=c.movimiento_id where h.venta_id=p_venta
      group by c.producto_id
    ), costos as (
      select i.id,i.cantidad,coalesce(n.costo,0) as costo
      from privado.cierres_adicionales_ot h join privado.cierres_adicionales_lineas_ot l on l.cierre_id=h.id
      join public.ventas_taller_items i on i.id=l.item_id
      left join netos n on n.producto_id=l.producto_id where h.venta_id=p_venta
    )
    update public.costos_venta_erp k set costo_total=c.costo,costo_unitario=round(c.costo/c.cantidad,6),actualizado=now()
      from costos c where k.id=c.id and (k.costo_total is distinct from c.costo or k.costo_unitario is distinct from round(c.costo/c.cantidad,6));
    return;
  end if;
  with venta as (
    select v.id, v.cotizacion_id, v.visita_id from public.ventas_taller v
    where v.id = p_venta and v.visita_id is not null
  ),
  consumo as (
    select c.cotizacion_linea_id, m.costo_total - coalesce((
      select sum(d.costo_total) from public.movimientos_stock_erp d
      where d.origen_id = m.id and d.tipo = 'consumo' and d.variacion > 0), 0) as costo
    from venta v
    join public.ordenes_trabajo o on o.visita_id = v.visita_id
    join public.consumos_ot_erp c on c.orden_id = o.id
    join public.movimientos_stock_erp m on m.id = c.movimiento_id
  ),
  lineas as (
    select l.id, row_number() over (order by l.orden) as posicion
    from venta v join public.cotizacion_lineas_erp l on l.cotizacion_id = v.cotizacion_id
    where l.retirada_en is null
  ),
  items as (
    select i.id, i.orden, i.cantidad from public.ventas_taller_items i
    where i.venta_id = p_venta and i.producto_id is null
  ),
  asignado as (
    select coalesce(it.orden, (select min(x.orden) from items x)) as orden, sum(c.costo) as costo
    from consumo c
    left join lineas l on l.id = c.cotizacion_linea_id
    left join items it on it.orden = l.posicion
    group by 1
  ),
  nuevo as (
    select i.id, coalesce(a.costo, 0) as costo, round(coalesce(a.costo, 0) / i.cantidad, 6) as unitario
    from items i left join asignado a on a.orden = i.orden
  )
  update public.costos_venta_erp k set costo_total = n.costo, costo_unitario = n.unitario, actualizado = now()
  from nuevo n
  where k.id = n.id and (k.costo_total is distinct from n.costo or k.costo_unitario is distinct from n.unitario);
end $$;

create or replace function public.convertir_adicionales_servicios_erp(p_id uuid,p_orden uuid,p_decisiones jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare
 v public.visitas;
 o public.ordenes_trabajo;
 q public.cotizaciones_erp;
 anterior privado.cierres_adicionales_ot;
 a jsonb;
 d jsonb;
 l jsonb;
 elecciones jsonb;
 base numeric:=0;
 impuesto numeric:=0;
 precio numeric;
 cliente text;
 documento text;
 placa text;
 venta uuid:=gen_random_uuid();
 item uuid;
 posicion integer:=0;
begin
 if auth.uid() is null or privado.rol_sistema() is distinct from 'admin' then
   raise exception 'Acceso denegado' using errcode='42501';
 end if;
 if p_id is null or p_orden is null or jsonb_typeof(p_decisiones) is distinct from 'array' then
   raise exception 'Decisiones inválidas' using errcode='22023';
 end if;
 if jsonb_array_length(p_decisiones) not between 1 and 2000 then raise exception 'Decisiones inválidas' using errcode='22023'; end if;
 if exists(select 1 from jsonb_array_elements(p_decisiones) x
   where jsonb_typeof(x) is distinct from 'object' or (x-array['clave','estado','motivo'])<>'{}'::jsonb
   or coalesce(length(x->>'clave'),0) not between 1 and 80
   or coalesce(x->>'estado','') not in ('realizada','diferida')
   or ((x->>'estado'='diferida') and coalesce(length(btrim(x->>'motivo')),0) not between 3 and 240)
   or ((x->>'estado'='realizada') and coalesce(btrim(x->>'motivo'),'')<>'')) then
   raise exception 'Decisiones inválidas' using errcode='22023';
 end if;
 if jsonb_array_length(p_decisiones)<>(select count(distinct x->>'clave') from jsonb_array_elements(p_decisiones) x) then
   raise exception 'Líneas duplicadas' using errcode='22023';
 end if;
 select jsonb_agg(jsonb_build_object('clave',x->>'clave','estado',x->>'estado',
   'motivo',case when x->>'estado'='diferida' then btrim(x->>'motivo') else null end) order by x->>'clave')
 into elecciones from jsonb_array_elements(p_decisiones) x;
 perform pg_advisory_xact_lock(hashtextextended('cierre-adicional:'||p_id::text,0));
 v:=privado.bloquear_visita_de_ot(p_orden);
 select * into o from public.ordenes_trabajo where id=p_orden for update;
 select * into anterior from privado.cierres_adicionales_ot where id=p_id;
 if found then
   if anterior.orden_id=p_orden and anterior.operador_id=auth.uid() and anterior.decisiones=elecciones then return anterior.venta_id; end if;
   raise exception 'Identificador ya utilizado' using errcode='22023';
 end if;
 if not coalesce((select habilitado from privado.control_adicionales_ot where unico for share),false) then
   raise exception 'Conversión consolidada deshabilitada hasta aprobación del montaje' using errcode='22023';
 end if;
 if o.estado<>'terminado' or v.estado<>'listo' or v.salida is not null then
   raise exception 'Termina y aprueba el control de calidad antes de consolidar' using errcode='22023';
 end if;
 if exists(select 1 from public.ventas_taller t where t.visita_id=v.id and t.anulada is null) then
   raise exception 'Ya existe una venta vigente' using errcode='22023';
 end if;
 select * into q from public.cotizaciones_erp where id=v.cotizacion_aprobada_id for update;
 if not found or q.estado<>'aprobada' or q.presupuesto_global or q.moneda<>'PEN' then
   raise exception 'Requiere principal aprobada en soles' using errcode='22023';
 end if;
 a:=public.alcance_consolidado_ot_erp(p_orden);
 if a is null or (a->>'pendientes')::int<>0 or (a->>'obsoletos')::int<>0
   or not exists(select 1 from jsonb_array_elements(a->'lineas') x where x->>'origen'='adicional' and (x->>'autorizada')::boolean) then
   raise exception 'Revisa las autorizaciones vigentes de la orden' using errcode='22023';
 end if;

 if jsonb_array_length(elecciones)<>(select count(*) from jsonb_array_elements(a->'lineas') x where (x->>'autorizada')::boolean) then
   raise exception 'Confirma cada línea autorizada' using errcode='22023';
 end if;
 for d in select value from jsonb_array_elements(elecciones) loop
   select x into l from jsonb_array_elements(a->'lineas') x where x->>'clave'=d->>'clave' and (x->>'autorizada')::boolean;
   if not found then raise exception 'Línea no autorizada' using errcode='22023'; end if;
   if d->>'estado'='realizada' then
     -- No redondear ni redistribuir importes para encajar en la representación antigua.
     precio:=round((l->>'subtotal')::numeric/(l->>'cantidad')::numeric,2);
     if length(btrim(l->>'descripcion'))<2 or precio>9999999999.99
       or round(precio*(l->>'cantidad')::numeric,2)<>(l->>'subtotal')::numeric
       or round((l->>'subtotal')::numeric*0.18,2)<>(l->>'igv')::numeric then
       raise exception 'Una línea requiere representación exacta de precio o afectación fiscal; no se ha generado venta' using errcode='22023';
     end if;
     base:=base+(l->>'subtotal')::numeric; impuesto:=impuesto+(l->>'igv')::numeric;
   end if;
 end loop;
 -- El costo se asigna solo si un repuesto tiene una única línea realizada por producto.
 -- Los consumos vinculados a una línea principal no se pueden trasladar a otra.
 perform pg_advisory_xact_lock_shared(202611300002);
 perform 1 from public.productos p where exists(
   select 1 from public.consumos_ot_erp c where c.orden_id=p_orden and c.producto_id=p.legacy_id
 ) order by p.legacy_id collate "C" for share;
 if exists(
   select x->>'producto_id' from jsonb_array_elements(a->'lineas') x
   join jsonb_array_elements(elecciones) e on e->>'clave'=x->>'clave' and e->>'estado'='realizada'
   where x->>'tipo'='almacenable' group by x->>'producto_id' having count(*)>1
 ) then raise exception 'Hay repuestos repetidos: se requiere asignación individual de consumos' using errcode='22023'; end if;
 if exists(
   with esperados as (
     select x->>'producto_id' as producto,x->>'unidad' as unidad,x->>'clave' as clave,(x->>'cantidad')::numeric as cantidad
     from jsonb_array_elements(a->'lineas') x join jsonb_array_elements(elecciones) e
       on e->>'clave'=x->>'clave' and e->>'estado'='realizada' where x->>'tipo'='almacenable'
   ), reales as (
     select c.producto_id as producto,p.unidad,sum(c.cantidad-c.devuelta) as cantidad
     from public.consumos_ot_erp c join public.productos p on p.legacy_id=c.producto_id
     where c.orden_id=p_orden group by c.producto_id,p.unidad
   )
   select 1 from esperados e full join reales r on r.producto=e.producto and r.unidad=e.unidad
   where coalesce(e.cantidad,0)<>coalesce(r.cantidad,0)
 ) then raise exception 'Los repuestos realizados no concilian con los consumos netos de la orden' using errcode='22023'; end if;
 if exists(select 1 from public.consumos_ot_erp c where c.orden_id=p_orden and c.cantidad>c.devuelta
   and c.cotizacion_linea_id is not null and not exists(
     select 1 from jsonb_array_elements(a->'lineas') x join jsonb_array_elements(elecciones) e
       on e->>'clave'=x->>'clave' and e->>'estado'='realizada'
     where x->>'clave'=c.cotizacion_linea_id::text and x->>'producto_id'=c.producto_id
   )) then raise exception 'Un consumo pertenece a otra línea de la cotización' using errcode='22023'; end if;
 if base<=0 or base+impuesto>9999999999.99 then raise exception 'Importe fuera de rango' using errcode='22023'; end if;
 select c.nombre,c.documento,h.placa into cliente,documento,placa
 from public.clientes c cross join public.vehiculos h where c.id=v.cliente_id and h.id=v.vehiculo_id;
 if not found then raise exception 'Datos de cliente o vehículo no disponibles' using errcode='22023'; end if;
 -- Registro privado previo, FK diferida: autoriza exclusivamente este INSERT de venta.
 insert into privado.cierres_adicionales_ot(id,orden_id,visita_id,principal_id,principal_revision,venta_id,operador_id,decisiones,alcance)
 values(p_id,p_orden,v.id,q.id,q.revision,venta,auth.uid(),elecciones,a);
 insert into public.ventas_taller(id,cotizacion_id,visita_id,cliente,documento,placa,subtotal,igv,registrada_por)
 values(venta,q.id,v.id,cliente,documento,placa,base,impuesto,auth.uid());
 for l in select value from jsonb_array_elements(a->'lineas') where (value->>'autorizada')::boolean loop
   select x into strict d from jsonb_array_elements(elecciones) x where x->>'clave'=l->>'clave';
   item:=null;
   if d->>'estado'='realizada' then
     posicion:=posicion+1;
     insert into public.ventas_taller_items(venta_id,orden,tipo,descripcion,cantidad,precio_unitario)
     values(venta,posicion,case when l->>'tipo'='almacenable' then 'repuesto' else 'servicio' end,btrim(l->>'descripcion'),(l->>'cantidad')::numeric,round((l->>'subtotal')::numeric/(l->>'cantidad')::numeric,2))
     returning id into item;
   end if;
   insert into privado.cierres_adicionales_lineas_ot(cierre_id,clave,documento_id,origen,item_id,estado,motivo,producto_id)
   values(p_id,l->>'clave',(l->>'documento')::uuid,l->>'origen',item,d->>'estado',d->>'motivo',
     case when l->>'tipo'='almacenable' then l->>'producto_id' end);
 end loop;
 if (select coalesce(sum(subtotal),0) from public.ventas_taller_items where venta_id=venta)<>base then
   raise exception 'Detalle de venta no conciliado' using errcode='22023';
 end if;
 perform privado.costear_consumos_venta_erp(venta);
 if (select coalesce(sum(costo_total),0) from public.costos_venta_erp where venta_id=venta) is distinct from
   (select coalesce(sum(m.costo_total-coalesce((select sum(d.costo_total) from public.movimientos_stock_erp d where d.origen_id=m.id and d.tipo='consumo' and d.variacion>0),0)),0)
    from public.consumos_ot_erp c join public.movimientos_stock_erp m on m.id=c.movimiento_id where c.orden_id=p_orden) then
   raise exception 'El costo neto de los consumos no se pudo asignar íntegramente' using errcode='22023';
 end if;
 update public.cotizaciones_erp set estado='convertida',venta_id=venta,revision=revision+1 where id=q.id;
 perform privado.registrar_evento_ot(p_orden,'cotizacion','Cierre comercial consolidado de servicios y repuestos');
 return venta;
end $$;

-- RPC compatible: la anterior firma conserva su implementación; esta es la entrada comercial.
create function public.convertir_adicionales_ot_erp(p_id uuid,p_orden uuid,p_decisiones jsonb) returns uuid
language sql set search_path='' as $$
 select public.convertir_adicionales_servicios_erp(p_id,p_orden,p_decisiones)
$$;
revoke all on function public.convertir_adicionales_ot_erp(uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.convertir_adicionales_ot_erp(uuid,uuid,jsonb) to authenticated;

-- Una vez cerrada la venta, los movimientos físicos de esa OT ya no pueden cambiar
-- cantidades. Un error en el INSERT/UPDATE revierte también el movimiento de kardex del RPC.
create function privado.proteger_consumo_cierre_adicional() returns trigger
language plpgsql security definer set search_path='' as $$
declare orden uuid;
begin
  orden:=case when tg_op='DELETE' then old.orden_id else new.orden_id end;
  if exists(select 1 from privado.cierres_adicionales_ot c where c.orden_id=orden) then
    raise exception 'La OT tiene cierre consolidado; no admite cambios de consumos' using errcode='22023';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
create trigger proteger_consumo_cierre_adicional before insert or update or delete on public.consumos_ot_erp
 for each row execute function privado.proteger_consumo_cierre_adicional();
revoke all on function privado.proteger_consumo_cierre_adicional() from public,anon,authenticated,service_role;

create or replace function public.alcance_consolidado_ot_erp(p_orden uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  o public.ordenes_trabajo;
  v public.visitas;
  q public.cotizaciones_erp;
begin
  if auth.uid() is null or coalesce(privado.rol_sistema(),'') not in ('admin','vendedor') then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  select * into o from public.ordenes_trabajo where id=p_orden;
  if not found then raise exception 'Orden no encontrada' using errcode='22023'; end if;
  select * into v from public.visitas where id=o.visita_id;
  select * into q from public.cotizaciones_erp where id=v.cotizacion_aprobada_id and visita_id=v.id;
  if not found or q.estado not in ('aprobada','convertida') or q.presupuesto_global then return null; end if;
  if exists(select 1 from privado.cierres_adicionales_ot where orden_id=p_orden) then
    return (select c.alcance||jsonb_build_object('estado_ot',o.estado,'habilitado',false) from privado.cierres_adicionales_ot c where c.orden_id=p_orden);
  end if;
  return (
    with principal as (
      select 'principal'::text as origen,q.id as documento,l.orden,l.id::text as clave,l.descripcion,l.unidad,
        l.producto_id,l.tipo,l.cantidad,l.subtotal,l.igv,l.total,true as autorizada
      from public.cotizacion_lineas_erp l where l.cotizacion_id=q.id and l.retirada_en is null
    ), adicionales as (
      select 'adicional'::text as origen,b.id as documento,(l->>'orden')::int as orden,
        b.id::text||':'||(l->>'orden') as clave,l->>'descripcion' as descripcion,l->>'unidad' as unidad,
        l->>'producto_id' as producto_id,l->>'tipo' as tipo,(l->>'cantidad')::numeric as cantidad,
        (l->>'subtotal')::numeric as subtotal,(l->>'igv')::numeric as igv,(l->>'total')::numeric as total,
        b.estado='aprobada' and b.principal_id=q.id and b.principal_revision=q.revision
          and (l->>'orden')::int=any(b.aprobadas) as autorizada
      from privado.borradores_adicionales_ot b cross join lateral jsonb_array_elements(b.lineas) l
      where b.orden_id=p_orden and b.estado in ('aprobada','rechazada')
    ), detalle as (select * from principal union all select * from adicionales),
    esperado as (
      select producto_id,unidad,sum(cantidad) as autorizada from detalle
      where autorizada and tipo='almacenable' and producto_id is not null group by producto_id,unidad
    ), consumo as (
      select c.producto_id,p.unidad,sum(c.cantidad-c.devuelta) as consumida
      from public.consumos_ot_erp c join public.productos p on p.legacy_id=c.producto_id
      where c.orden_id=p_orden group by c.producto_id,p.unidad
    ), comparacion as (
      select coalesce(e.producto_id,c.producto_id) as producto_id,coalesce(e.unidad,c.unidad) as unidad,
        coalesce(e.autorizada,0) as autorizada,coalesce(c.consumida,0) as consumida
      from esperado e full join consumo c on c.producto_id=e.producto_id and c.unidad=e.unidad
    )
    select jsonb_build_object('orden',p_orden,'principal',q.id,'revision',q.revision,
      'estado_ot',o.estado,
      'habilitado',coalesce((select habilitado from privado.control_adicionales_ot where unico),false),
      'pendientes',(select count(*) from privado.borradores_adicionales_ot where orden_id=p_orden and estado='enviada'),
      'obsoletos',(select count(*) from privado.borradores_adicionales_ot where orden_id=p_orden and estado='aprobada'
        and (principal_id<>q.id or principal_revision<>q.revision)),
      'subtotal',coalesce(sum(subtotal) filter(where autorizada),0),
      'igv',coalesce(sum(igv) filter(where autorizada),0),
      'total',coalesce(sum(total) filter(where autorizada),0),
      'lineas',coalesce(jsonb_agg(to_jsonb(d) order by case when origen='principal' then 0 else 1 end,documento,orden),'[]'::jsonb),
      'consumos',coalesce((select jsonb_agg(to_jsonb(c) order by producto_id,unidad) from comparacion c),'[]'::jsonb))
    from detalle d
  );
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
      ('20261207102800','conversion_adicionales_repuestos');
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
