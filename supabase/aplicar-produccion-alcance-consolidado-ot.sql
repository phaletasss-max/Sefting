-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261207102600_alcance_consolidado_ot.sql … 20261207102600_alcance_consolidado_ot.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.responder_adicional_ot_erp(uuid,uuid,boolean,integer[],text,text)') is not null) then
    raise exception 'Falta una migración anterior (20261207102500_aprobacion_adicionales_ot). Aplica primero las migraciones previas.';
  end if;
  if to_regclass('privado.control_adicionales_ot') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207102600_alcance_consolidado_ot.sql
-- ---------------------------------------------------------------------

-- PT-24.1: conciliación del alcance comercial autorizado desde registros reales.
-- Mientras el cierre de venta no consuma este contrato, no activar envíos de adicionales.
create table privado.control_adicionales_ot (
  unico boolean primary key default true check(unico),
  habilitado boolean not null default false
);
insert into privado.control_adicionales_ot default values;
alter table privado.control_adicionales_ot enable row level security;
revoke all on privado.control_adicionales_ot from public,anon,authenticated,service_role;

create or replace function public.enviar_adicional_ot_erp(p_id uuid,p_orden uuid,p_motivo text) returns uuid
language plpgsql security definer set search_path='' as $$
declare
 b privado.borradores_adicionales_ot;
 v public.visitas;
 o public.ordenes_trabajo;
 q public.cotizaciones_erp;
 m text:=btrim(coalesce(p_motivo,''));
begin
 -- Toda ampliación requiere revisión comercial de administración. No sustituye la aceptación del cliente.
 if auth.uid() is null or privado.rol_sistema() is distinct from 'admin' then
   raise exception 'Acceso denegado' using errcode='42501';
 end if;
 if not coalesce((select habilitado from privado.control_adicionales_ot where unico for share),false) then
   raise exception 'Envío de adicionales deshabilitado hasta validar la venta consolidada' using errcode='22023';
 end if;
 if length(m) not between 3 and 240 then raise exception 'Indica el motivo de revisión comercial' using errcode='22023'; end if;
 v:=privado.bloquear_visita_de_ot(p_orden);
 select * into o from public.ordenes_trabajo where id=p_orden for update;
 select * into b from privado.borradores_adicionales_ot where id=p_id and orden_id=p_orden for update;
 if not found then raise exception 'Adicional no encontrado en esta orden' using errcode='22023'; end if;
 if b.estado='enviada' and b.enviada_por=auth.uid() and b.motivo_envio=m then return b.id; end if;
 if b.estado<>'borrador' or privado.contexto_adicional_ot(p_orden) is null then
   raise exception 'El adicional u orden ya no admite envío' using errcode='22023';
 end if;
 select * into q from public.cotizaciones_erp where id=b.principal_id for share;
 if q.id is distinct from v.cotizacion_aprobada_id or q.revision is distinct from b.principal_revision
   or q.estado<>'aprobada' then raise exception 'Cambió la cotización principal' using errcode='22023'; end if;
 if exists(select 1 from jsonb_array_elements(b.lineas) l where l->>'producto_id' is not null and
   not exists(select 1 from public.productos p where p.legacy_id=l->>'producto_id' and p.activo and p.tipo=l->>'tipo')) then
   raise exception 'Un artículo ya no está disponible' using errcode='22023';
 end if;
 update privado.borradores_adicionales_ot set estado='enviada',enviada=clock_timestamp(),enviada_por=auth.uid(),
  vence=(now() at time zone 'America/Lima')::date+vigencia,estado_previo=o.estado,motivo_envio=m where id=b.id;
 perform set_config('sefting.ot_nota','Pendiente de respuesta a cotización adicional',true);
 update public.ordenes_trabajo set estado='esperando_aprobacion',estado_desde=now() where id=p_orden;
 perform privado.registrar_evento_ot(p_orden,'cotizacion','Adicional enviado; revisión comercial registrada');
 return b.id;
end $$;

create function public.alcance_consolidado_ot_erp(p_orden uuid) returns jsonb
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
revoke all on function public.alcance_consolidado_ot_erp(uuid) from public,anon,authenticated,service_role;
grant execute on function public.alcance_consolidado_ot_erp(uuid) to authenticated;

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
      ('20261207102600','alcance_consolidado_ot');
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
