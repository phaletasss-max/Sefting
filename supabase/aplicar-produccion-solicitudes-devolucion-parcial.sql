-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261207101300_solicitudes_devolucion_parcial.sql … 20261207101300_solicitudes_devolucion_parcial.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (coalesce((select strpos(p.prosrc,'cxp_saldo_favor')>0 from pg_proc p where p.oid=to_regprocedure('public.dashboard_erp(text,integer)')),false)) then
    raise exception 'Falta una migración anterior (20261207101200_conciliacion_cxp_dashboard). Aplica primero las migraciones previas.';
  end if;
  if to_regclass('privado.solicitudes_devolucion_parcial_erp') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207101300_solicitudes_devolucion_parcial.sql
-- ---------------------------------------------------------------------

-- PT-09.2: solicitudes preliminares de devolución parcial.
-- Solo guarda una propuesta inmutable; NO modifica venta, cobros, CxC ni kardex.
-- Alcance inicial: mostrador directo PEN con desglose y salidas originales conciliados.
create table privado.solicitudes_devolucion_parcial_erp (
  id uuid primary key,
  venta_id uuid not null references public.ventas_taller(id),
  operador_id uuid not null references public.perfiles(id),
  motivo text not null check(length(motivo) between 3 and 240),
  solicitud jsonb not null,
  contexto jsonb not null,
  propuesta jsonb not null,
  registrada timestamptz not null default now()
);
create index solicitudes_devolucion_parcial_venta_idx
  on privado.solicitudes_devolucion_parcial_erp(venta_id,registrada desc);
alter table privado.solicitudes_devolucion_parcial_erp enable row level security;
revoke all on privado.solicitudes_devolucion_parcial_erp from public,anon,authenticated,service_role;

create function public.contexto_devolucion_parcial_erp(p_venta uuid)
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
revoke all on function public.contexto_devolucion_parcial_erp(uuid) from public,anon,authenticated,service_role;
grant execute on function public.contexto_devolucion_parcial_erp(uuid) to authenticated;

create function public.guardar_solicitud_devolucion_parcial_erp(p_id uuid,p_venta uuid,p_motivo text,p_lineas jsonb)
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
    if not found or v_cantidad<=0 or v_cantidad>(v_linea->>'cantidad')::bigint then
      raise exception 'Cantidad o línea fuera de la venta' using errcode='22023';
    end if;
    if exists(select 1 from jsonb_array_elements(v_partidas) p where p->>'linea_id'=v_linea->>'id') then
      raise exception 'No repitas líneas' using errcode='22023';
    end if;
    v_b:=round((v_linea->>'base')::numeric*v_cantidad/(v_linea->>'cantidad')::numeric);
    v_i:=round((v_linea->>'igv')::numeric*v_cantidad/(v_linea->>'cantidad')::numeric);
    v_base:=v_base+v_b; v_igv:=v_igv+v_i;
    v_partidas:=v_partidas||jsonb_build_array(jsonb_build_object(
      'linea_id',v_linea->>'id','cantidad',v_cantidad,'base',v_b,'igv',v_i,'total',v_b+v_i,
      'cantidad_restante',(v_linea->>'cantidad')::bigint-v_cantidad,
      'devolver_stock',(v_item->>'devolver_stock')::boolean,'origen_id',v_linea->>'origen_id'));
  end loop;
  v_total:=v_base+v_igv;
  v_neto:=(v_ctx->>'base')::bigint+(v_ctx->>'igv')::bigint-v_total;
  v_cobrado:=(v_ctx->>'cobrado')::bigint;
  v_reembolso:=greatest(v_cobrado-v_neto,0);
  v_prop:=jsonb_build_object('id',p_id,'venta_id',p_venta,'estado','propuesta','base',v_base,'igv',v_igv,
    'total',v_total,'neto_nuevo',v_neto,'reembolso',v_reembolso,'saldo_nuevo',greatest(v_neto-v_cobrado,0),
    'reduccion_deuda',v_total-v_reembolso,'requiere_revision_fiscal',v_ctx->'requiere_revision_fiscal','partidas',v_partidas);
  insert into privado.solicitudes_devolucion_parcial_erp(id,venta_id,operador_id,motivo,solicitud,contexto,propuesta)
    values(p_id,p_venta,v_actor,v_motivo,p_lineas,v_ctx,v_prop);
  return v_prop;
end $$;
revoke all on function public.guardar_solicitud_devolucion_parcial_erp(uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.guardar_solicitud_devolucion_parcial_erp(uuid,uuid,text,jsonb) to authenticated;

create function public.solicitudes_devolucion_parcial_erp(p_venta uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or coalesce(privado.rol_sistema(),'') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('propuesta',s.propuesta,'motivo',s.motivo,'registrada',s.registrada)
    order by s.registrada desc,s.id) from
    (select * from privado.solicitudes_devolucion_parcial_erp where venta_id=p_venta
      order by registrada desc,id limit 100) s),'[]'::jsonb);
end $$;
revoke all on function public.solicitudes_devolucion_parcial_erp(uuid) from public,anon,authenticated,service_role;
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
      ('20261207101300','solicitudes_devolucion_parcial');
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
