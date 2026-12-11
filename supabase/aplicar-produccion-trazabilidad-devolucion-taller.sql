-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261211164000_trazabilidad_devolucion_taller.sql … 20261211164000_trazabilidad_devolucion_taller.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='guardar_solicitud_devolucion_parcial_erp' and strpos(p.prosrc,'v_neto=0 and')>0)) then
    raise exception 'Falta una migración anterior (20261211162000_cierre_acumulado_devolucion). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.trazabilidad_devolucion_taller_erp(uuid)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261211164000_trazabilidad_devolucion_taller.sql
-- ---------------------------------------------------------------------

-- PT-09.2: diagnóstico administrativo de la trazabilidad física de una venta de taller.
-- Solo lectura. No autoriza devolver, recuperar costos ni modificar una OT cerrada.
-- Únicamente se resuelve el cierre consolidado con asignación explícita por producto.
create function public.trazabilidad_devolucion_taller_erp(p_venta uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 v public.ventas_taller;
 h privado.cierres_adicionales_ot;
begin
 if auth.uid() is null or privado.rol_sistema() is distinct from 'admin' then
  raise exception 'Acceso denegado' using errcode='42501';
 end if;
 select * into v from public.ventas_taller where id=p_venta;
 if not found or v.visita_id is null then return null; end if;
 select * into h from privado.cierres_adicionales_ot where venta_id=v.id;
 if not found then
  return jsonb_build_object('venta',v.id,'orden',null,'estado','sin_cierre','lineas','[]'::jsonb);
 end if;
 if (select count(*) from public.ventas_taller_items where venta_id=v.id)>2000
   or (select count(*) from public.consumos_ot_erp where orden_id=h.orden_id)>5000 then
  return jsonb_build_object('venta',v.id,'orden',h.orden_id,'estado','limite','lineas','[]'::jsonb);
 end if;
 return (
 with asignadas as (
   select i.id,i.orden,i.tipo,i.descripcion,i.cantidad,l.producto_id,l.clave,
     l.item_id is not null and l.estado='realizada' as vinculada
   from public.ventas_taller_items i
   left join privado.cierres_adicionales_lineas_ot l on l.cierre_id=h.id and l.item_id=i.id
   where i.venta_id=v.id
 ), origenes as (
   select a.id as item,c.id,c.movimiento_id,c.producto_id,c.almacen,c.cantidad,c.devuelta,
      c.cantidad-c.devuelta as neta,
      m.id is not null and m.tipo='consumo' and m.referencia=h.orden_id
       and m.producto_id=c.producto_id and m.almacen=c.almacen
       and m.variacion=-c.cantidad and m.costo_unitario is not null
       and (c.cotizacion_linea_id is null or c.cotizacion_linea_id::text=a.clave)
       and c.devuelta=coalesce((select sum(d.cantidad) from public.devoluciones_consumo_ot_erp d where d.consumo_id=c.id),0)
       and c.devuelta=coalesce((select sum(d.variacion) from public.movimientos_stock_erp d where d.origen_id=m.id and d.tipo='consumo' and d.variacion>0 and d.referencia=h.orden_id),0)
       and not exists(select 1 from public.movimientos_stock_erp d where d.origen_id=m.id and d.tipo='devolucion')
       as verificado
   from asignadas a join public.consumos_ot_erp c on c.orden_id=h.orden_id and c.producto_id=a.producto_id
   left join public.movimientos_stock_erp m on m.id=c.movimiento_id
   where a.tipo='repuesto'
 ), evaluadas as (
   select a.*,
    coalesce((select sum(o.neta) from origenes o where o.item=a.id),0) as consumo_neto,
    coalesce((select bool_and(o.verificado) from origenes o where o.item=a.id),false) as origen_valido,
    coalesce((select jsonb_agg(jsonb_build_object('consumo',o.id,'movimiento',o.movimiento_id,'almacen',o.almacen,
       'cantidad',o.cantidad,'devuelta',o.devuelta,'neta',o.neta,'verificado',coalesce(o.verificado,false))
       order by o.id) from origenes o where o.item=a.id),'[]'::jsonb) as origenes
   from asignadas a
 )
 select jsonb_build_object('venta',v.id,'orden',h.orden_id,'estado',case when v.anulada is not null then 'anulada' else 'revisada' end,
 'lineas',coalesce(jsonb_agg(jsonb_build_object('id',e.id,'tipo',e.tipo,'descripcion',e.descripcion,
 'cantidad',e.cantidad,'producto',e.producto_id,'consumo_neto',e.consumo_neto,
 'estado',case when not coalesce(e.vinculada,false) then 'no_conciliado'
    when e.tipo='servicio' and e.producto_id is null then 'sin_stock'
    when e.tipo='repuesto' and e.producto_id is not null and e.origen_valido and e.consumo_neto=e.cantidad
      and not exists(select 1 from asignadas a where a.id<>e.id and a.producto_id=e.producto_id) then 'conciliado'
    else 'no_conciliado' end,
 'origenes',e.origenes) order by e.orden,e.id),'[]'::jsonb))
 from evaluadas e
 );
end $$;
revoke all on function public.trazabilidad_devolucion_taller_erp(uuid) from public,anon,authenticated,service_role;
grant execute on function public.trazabilidad_devolucion_taller_erp(uuid) to authenticated;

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
      ('20261211164000','trazabilidad_devolucion_taller');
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
