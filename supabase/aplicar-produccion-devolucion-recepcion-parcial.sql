-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261210180000_devolucion_recepcion_parcial.sql … 20261210180000_devolucion_recepcion_parcial.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.pendientes_fiscales_servicio(text)') is not null) then
    raise exception 'Falta una migración anterior (20261210174000_consulta_pendientes_fiscales). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.devolver_compra_recepcion_parcial_erp(uuid,uuid,jsonb,text,text,boolean)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261210180000_devolucion_recepcion_parcial.sql
-- ---------------------------------------------------------------------

-- PT-08.3: crédito confirmado por mercadería ya recibida durante recepción parcial.
-- Las recepciones siguen siendo cantidades brutas entregadas; no se reabre el pendiente
-- para reposiciones. Crédito registrado en la orden; CxP reconocida al cierre completo.
-- No cambiar promedio ponderado ni crear notas fiscales o compensaciones entre compras.
create function privado.devolver_compra_confirmada_erp(p_id uuid,p_compra uuid,p_lineas jsonb,p_referencia text,p_motivo text,p_admite_parcial boolean)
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
  v_recibida numeric;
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
  if not found or v_compra.anulada is not null or (v_compra.recibida_en is null and (p_admite_parcial is distinct from true or v_compra.recepcion_iniciada_en is null or v_compra.aprobacion<>'aprobada')) then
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
    v_recibida:=case when v_compra.recibida_en is not null then v_linea.cantidad else
      coalesce((select sum(r.cantidad) from privado.recepcion_lineas_erp r where r.linea_id=v_linea.id),0) end;
    if v_cantidad>v_recibida-v_devuelta then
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

revoke all on function privado.devolver_compra_confirmada_erp(uuid,uuid,jsonb,text,text,boolean) from public,anon,authenticated,service_role;
create or replace function public.devolver_compra_erp(p_id uuid,p_compra uuid,p_lineas jsonb,p_referencia text,p_motivo text)
returns uuid language sql security definer set search_path='' as $$
  select privado.devolver_compra_confirmada_erp(p_id,p_compra,p_lineas,p_referencia,p_motivo,false);
$$;
create function public.devolver_compra_recepcion_parcial_erp(p_id uuid,p_compra uuid,p_lineas jsonb,p_referencia text,p_motivo text,p_credito_sin_reposicion boolean)
returns uuid language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  if p_credito_sin_reposicion is distinct from true then
    raise exception 'Confirma crédito sin reposición; se reconoce al cierre de la orden' using errcode='22023';
  end if;
  return privado.devolver_compra_confirmada_erp(p_id,p_compra,p_lineas,p_referencia,p_motivo,true);
end $$;
revoke all on function public.devolver_compra_recepcion_parcial_erp(uuid,uuid,jsonb,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.devolver_compra_recepcion_parcial_erp(uuid,uuid,jsonb,text,text,boolean) to authenticated;
create or replace function public.lineas_devolucion_compra_erp(p_compra uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  if not exists(select 1 from public.compras_erp c where c.id=p_compra and (c.recibida_en is not null or (c.recepcion_iniciada_en is not null and c.aprobacion='aprobada')) and c.anulada is null) then
    raise exception 'La orden debe estar recibida y vigente' using errcode='22023';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id',l.id,'nombre',l.producto_nombre,'almacen',l.almacen,
      'recibida',r.recibida,'devuelta',x.devuelta,'maximo',
      greatest(least(r.recibida-x.devuelta,floor((coalesce(s.cantidad,0)-privado.reservado_stock_erp(l.producto,l.almacen))*1000)/1000),0)) order by l.orden)
    from public.lineas_compra_erp l
    left join public.saldos_stock_erp s on s.producto_id=l.producto and s.almacen=l.almacen
    cross join lateral(select coalesce(sum(d.cantidad),0) as devuelta from public.devoluciones_proveedor_lineas_erp d where d.linea_id=l.id) x
    cross join lateral(select case when c.recibida_en is not null then l.cantidad else coalesce((select sum(a.cantidad) from privado.recepcion_lineas_erp a where a.linea_id=l.id),0) end as recibida from public.compras_erp c where c.id=l.compra_id) r
    where l.compra_id=p_compra and r.recibida>0
  ),'[]'::jsonb);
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
      ('20261210180000','devolucion_recepcion_parcial');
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
