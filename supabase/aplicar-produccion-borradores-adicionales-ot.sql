-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261207102200_borradores_adicionales_ot.sql … 20261207102200_borradores_adicionales_ot.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.bandeja_descuentos_erp(text,integer,integer)') is not null) then
    raise exception 'Falta una migración anterior (20261207102100_bandeja_descuentos). Aplica primero las migraciones previas.';
  end if;
  if to_regclass('privado.borradores_adicionales_ot') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207102200_borradores_adicionales_ot.sql
-- ---------------------------------------------------------------------

-- PT-24.1: borradores persistentes adicionales, sin modificar la aprobación principal.
-- No entran en cotizaciones_erp hasta que exista conversión consolidada. No reservan stock,
-- no alteran estados de OT, no autorizan trabajo y no generan venta.
create table privado.borradores_adicionales_ot (
  id uuid primary key,
  orden_id uuid not null references public.ordenes_trabajo(id),
  principal_id uuid not null references public.cotizaciones_erp(id),
  principal_revision integer not null check(principal_revision>0),
  creado_por uuid not null references public.perfiles(id),
  creado timestamptz not null default now(),
  solicitud jsonb not null,
  lineas jsonb not null,
  subtotal numeric(12,2) not null check(subtotal>=0),
  igv numeric(12,2) not null check(igv>=0),
  total numeric(12,2) generated always as (subtotal+igv) stored,
  vigencia integer not null check(vigencia between 1 and 365),
  condiciones text not null check(length(condiciones)<=1000),
  garantia text not null check(length(garantia)<=500)
);
create index borradores_adicionales_ot_idx on privado.borradores_adicionales_ot(orden_id,creado desc,id);
alter table privado.borradores_adicionales_ot enable row level security;
revoke all on privado.borradores_adicionales_ot from public,anon,authenticated,service_role;

create function privado.contexto_adicional_ot(p_orden uuid) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('orden',o.id,'visita',v.id,'principal',q.id,'revision',q.revision,
   'cliente',c.nombre,'vehiculo',concat_ws(' · ',h.placa,h.marca,h.modelo),
   'codigo',q.codigo,'version',q.version,'estado_ot',o.estado)
 from public.ordenes_trabajo o join public.visitas v on v.id=o.visita_id
 join public.cotizaciones_erp q on q.id=v.cotizacion_aprobada_id and q.visita_id=v.id
 join public.clientes c on c.id=v.cliente_id join public.vehiculos h on h.id=v.vehiculo_id
 where o.id=p_orden and o.estado in ('en_reparacion','esperando_repuestos')
   and v.salida is null and v.estado='en_proceso'
   and q.estado='aprobada' and not q.presupuesto_global and q.reemplazada_por is null
   and not exists(select 1 from public.ventas_taller t where t.visita_id=v.id and t.anulada is null)
$$;
revoke all on function privado.contexto_adicional_ot(uuid) from public,anon,authenticated,service_role;

create function public.contexto_adicional_ot_erp(p_orden uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or coalesce(privado.rol_sistema(),'') not in ('admin','vendedor') then
   raise exception 'Acceso denegado' using errcode='42501';
 end if;
 return privado.contexto_adicional_ot(p_orden);
end $$;
revoke all on function public.contexto_adicional_ot_erp(uuid) from public,anon,authenticated,service_role;
grant execute on function public.contexto_adicional_ot_erp(uuid) to authenticated;

create function public.guardar_adicional_ot_erp(p_id uuid,p_orden uuid,p_vigencia integer,p_condiciones text,p_garantia text,p_lineas jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  v_actor uuid:=auth.uid();
  v_visita public.visitas;
  v_ctx jsonb;
  v_anterior privado.borradores_adicionales_ot;
  v_solicitud jsonb;
  v_condiciones text:=btrim(coalesce(p_condiciones,''));
  v_garantia text:=btrim(coalesce(p_garantia,''));
  v_item jsonb;
  v_producto text;
  v_tipo text;
  v_nombre text;
  v_unidad text;
  v_importes record;
  v_lineas jsonb:='[]'::jsonb;
  v_subtotal numeric:=0;
  v_igv numeric:=0;
  v_orden integer:=0;
begin
  if v_actor is null or coalesce(privado.rol_sistema(),'') not in ('admin','vendedor') then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  if p_id is null or p_orden is null or p_vigencia is null then raise exception 'Solicitud inválida' using errcode='22023'; end if;
  perform privado.validar_datos_cotizacion(p_vigencia,v_condiciones,v_garantia,p_lineas);
  v_solicitud:=jsonb_build_object('orden',p_orden,'vigencia',p_vigencia,'condiciones',v_condiciones,'garantia',v_garantia,'lineas',p_lineas);
  perform pg_advisory_xact_lock(hashtextextended('adicional-ot:'||p_id::text,0));
  select * into v_anterior from privado.borradores_adicionales_ot where id=p_id;
  if found then
    if v_anterior.orden_id=p_orden and v_anterior.creado_por=v_actor and v_anterior.solicitud=v_solicitud then return p_id; end if;
    raise exception 'Identificador ya utilizado para otro adicional' using errcode='22023';
  end if;
  v_visita:=privado.bloquear_visita_de_ot(p_orden);
  perform 1 from public.ordenes_trabajo where id=p_orden for no key update;
  v_ctx:=privado.contexto_adicional_ot(p_orden);
  if v_ctx is null then raise exception 'La OT no admite un borrador adicional; requiere reparación activa, aprobación principal y ausencia de venta' using errcode='22023'; end if;
  perform 1 from public.cotizaciones_erp where id=(v_ctx->>'principal')::uuid for share;
  if (select count(*) from privado.borradores_adicionales_ot where orden_id=p_orden)>=100 then
    raise exception 'La orden alcanzó el máximo de borradores adicionales' using errcode='22023';
  end if;

  for v_item in select value from jsonb_array_elements(p_lineas) loop
    v_orden:=v_orden+1;
    if jsonb_typeof(v_item) is distinct from 'object'
      or (v_item-array['producto_id','tipo','descripcion','unidad','cantidad','precio','descuento','afectacion'])<>'{}'::jsonb
      or coalesce(jsonb_typeof(v_item->'producto_id'),'null') not in ('null','string')
      or coalesce(v_item->>'cantidad','') !~ '^[0-9]{1,5}(\.[0-9]{1,3})?$'
      or coalesce(v_item->>'precio','') !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$'
      or coalesce(v_item->>'descuento','') !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$'
      or coalesce(v_item->>'afectacion','') not in ('gravado','exonerado')
      or coalesce(length(btrim(v_item->>'descripcion')),0) not between 1 and 240
      or coalesce(length(btrim(v_item->>'unidad')),0) not between 1 and 12 then
      raise exception 'Revisa la línea %',v_orden using errcode='22023';
    end if;
    v_producto:=v_item->>'producto_id';v_tipo:=v_item->>'tipo';
    v_nombre:=btrim(v_item->>'descripcion');v_unidad:=btrim(v_item->>'unidad');
    if (v_producto is null)<>(v_tipo is null) or (v_producto is not null and v_tipo not in ('almacenable','servicio')) then
      raise exception 'Artículo inválido' using errcode='22023';
    end if;
    if v_producto is not null then
      select btrim(p.nombre),btrim(p.unidad) into v_nombre,v_unidad
        from public.productos p where p.legacy_id=v_producto and p.tipo=v_tipo and p.activo for share;
      if not found or length(v_nombre) not between 1 and 240 or length(v_unidad) not between 1 and 12 then
        raise exception 'Artículo no disponible' using errcode='22023';
      end if;
    end if;
    if (v_item->>'cantidad')::numeric<=0 then raise exception 'Cantidad inválida' using errcode='22023'; end if;
    select * into v_importes from privado.importes_linea_cotizacion((v_item->>'cantidad')::numeric,
      (v_item->>'precio')::numeric,(v_item->>'descuento')::numeric,v_item->>'afectacion');
    if v_importes.error is not null then raise exception '%',v_importes.error using errcode='22023'; end if;
    v_subtotal:=v_subtotal+v_importes.subtotal;v_igv:=v_igv+v_importes.igv;
    v_lineas:=v_lineas||jsonb_build_array(jsonb_build_object('orden',v_orden,'producto_id',v_producto,'tipo',v_tipo,
      'descripcion',v_nombre,'unidad',v_unidad,'cantidad',(v_item->>'cantidad')::numeric,
      'precio_unitario',(v_item->>'precio')::numeric,'descuento',(v_item->>'descuento')::numeric,'afectacion',v_item->>'afectacion',
      'subtotal',v_importes.subtotal,'igv',v_importes.igv,'total',v_importes.total));
  end loop;
  if v_subtotal+v_igv not between 0.01 and 9999999999.99 then raise exception 'Importe fuera de rango' using errcode='22023'; end if;
  insert into privado.borradores_adicionales_ot(id,orden_id,principal_id,principal_revision,creado_por,solicitud,lineas,subtotal,igv,vigencia,condiciones,garantia)
  values(p_id,p_orden,(v_ctx->>'principal')::uuid,(v_ctx->>'revision')::int,v_actor,v_solicitud,v_lineas,v_subtotal,v_igv,p_vigencia,v_condiciones,v_garantia);
  return p_id;
end $$;
revoke all on function public.guardar_adicional_ot_erp(uuid,uuid,integer,text,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.guardar_adicional_ot_erp(uuid,uuid,integer,text,text,jsonb) to authenticated;

create function public.borradores_adicionales_ot_erp(p_orden uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or coalesce(privado.rol_sistema(),'') not in ('admin','vendedor') then
   raise exception 'Acceso denegado' using errcode='42501';
 end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'principal',b.principal_id,'revision',b.principal_revision,
   'creado',b.creado,'subtotal',b.subtotal,'igv',b.igv,'total',b.total,'lineas',b.lineas,
   'vigencia',b.vigencia,'condiciones',b.condiciones,'garantia',b.garantia,'estado','borrador')
   order by b.creado desc,b.id) from privado.borradores_adicionales_ot b where b.orden_id=p_orden),'[]'::jsonb);
end $$;
revoke all on function public.borradores_adicionales_ot_erp(uuid) from public,anon,authenticated,service_role;
grant execute on function public.borradores_adicionales_ot_erp(uuid) to authenticated;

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
      ('20261207102200','borradores_adicionales_ot');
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
