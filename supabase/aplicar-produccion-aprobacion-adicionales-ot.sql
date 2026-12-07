-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261207102500_aprobacion_adicionales_ot.sql … 20261207102500_aprobacion_adicionales_ot.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (exists(select 1 from pg_trigger where tgrelid=to_regclass('privado.autorizaciones_descuento_cotizacion') and tgname='auditoria_autorizaciones_descuento')) then
    raise exception 'Falta una migración anterior (20261207102400_descuento_auditoria_venta). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.responder_adicional_ot_erp(uuid,uuid,boolean,integer[],text,text)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207102500_aprobacion_adicionales_ot.sql
-- ---------------------------------------------------------------------

-- PT-24.1: envío y respuesta presencial documentada de adicionales.
-- No representa firma electrónica ni habilita consumo/facturación de las líneas.
alter table privado.borradores_adicionales_ot
  add column estado text not null default 'borrador' check(estado in ('borrador','enviada','aprobada','rechazada')),
  add column enviada timestamptz,
  add column enviada_por uuid references public.perfiles(id),
  add column vence date,
  add column estado_previo text check(estado_previo in ('en_reparacion','esperando_repuestos')),
  add column motivo_envio text,
  add column resuelta timestamptz,
  add column resuelta_por uuid references public.perfiles(id),
  add column firmante text,
  add column motivo text,
  add column aprobadas integer[] not null default '{}',
  add constraint adicional_ot_estado_coherente check(
    (estado='borrador' and enviada is null and resuelta is null and cardinality(aprobadas)=0)
    or (estado='enviada' and enviada is not null and enviada_por is not null and vence is not null
      and estado_previo is not null and resuelta is null and cardinality(aprobadas)=0)
    or (estado in ('aprobada','rechazada') and enviada is not null and resuelta is not null
      and resuelta_por is not null and firmante is not null and motivo is not null
      and ((estado='aprobada' and cardinality(aprobadas)>0) or (estado='rechazada' and cardinality(aprobadas)=0)))
  );
create unique index adicional_ot_uno_enviado on privado.borradores_adicionales_ot(orden_id) where estado='enviada';
create trigger auditoria_borradores_adicionales after insert or update or delete on privado.borradores_adicionales_ot
  for each row execute function privado.registrar_auditoria();

-- Una ampliación pendiente mantiene la OT detenida, incluso si otro RPC intenta avanzar.
create function privado.proteger_ot_adicional_pendiente() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if old.estado='esperando_aprobacion' and new.estado is distinct from old.estado
    and exists(select 1 from privado.borradores_adicionales_ot b where b.orden_id=old.id and b.estado='enviada') then
    raise exception 'Resuelve el adicional pendiente antes de continuar o cancelar la orden' using errcode='22023';
  end if;
  return new;
end $$;
create trigger proteger_ot_adicional_pendiente before update of estado on public.ordenes_trabajo
  for each row execute function privado.proteger_ot_adicional_pendiente();
revoke all on function privado.proteger_ot_adicional_pendiente() from public,anon,authenticated,service_role;

-- El flujo anterior no sabe sumar los adicionales: impedir que facture una OT incompleta.
create function privado.proteger_venta_adicional_ot() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.visita_id is not null then
    perform 1 from public.visitas where id=new.visita_id for no key update;
    if exists(select 1 from privado.borradores_adicionales_ot b
      join public.ordenes_trabajo o on o.id=b.orden_id where o.visita_id=new.visita_id
      and b.estado in ('enviada','aprobada')) then
      raise exception 'La orden tiene adicionales: requiere conversión consolidada' using errcode='22023';
    end if;
  end if;
  return new;
end $$;
create trigger proteger_venta_adicional_ot before insert on public.ventas_taller
  for each row execute function privado.proteger_venta_adicional_ot();
revoke all on function privado.proteger_venta_adicional_ot() from public,anon,authenticated,service_role;

create function public.enviar_adicional_ot_erp(p_id uuid,p_orden uuid,p_motivo text) returns uuid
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
revoke all on function public.enviar_adicional_ot_erp(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.enviar_adicional_ot_erp(uuid,uuid,text) to authenticated;

create function public.responder_adicional_ot_erp(p_id uuid,p_orden uuid,p_aprobar boolean,p_lineas integer[],p_nombre text,p_motivo text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 b privado.borradores_adicionales_ot;
 v public.visitas;
 o public.ordenes_trabajo;
 q public.cotizaciones_erp;
 nombre text:=btrim(coalesce(p_nombre,''));
 m text:=btrim(coalesce(p_motivo,''));
 elegidas integer[];
 destino text;
begin
 if auth.uid() is null or coalesce(privado.rol_sistema(),'') not in ('admin','vendedor') then
   raise exception 'Acceso denegado' using errcode='42501';
 end if;
 if p_aprobar is null or p_lineas is null or cardinality(p_lineas)>100 or length(nombre) not between 3 and 120
   or length(m) not between 3 and 240 then raise exception 'Revisa la evidencia de respuesta' using errcode='22023'; end if;
 select coalesce(array_agg(x order by x),'{}') into elegidas from unnest(p_lineas) x;
 if cardinality(elegidas)<>(select count(distinct x) from unnest(elegidas) x)
   or p_aprobar<>(cardinality(elegidas)>0) then raise exception 'Selección de líneas inválida' using errcode='22023'; end if;
 destino:=case when p_aprobar then 'aprobada' else 'rechazada' end;
 v:=privado.bloquear_visita_de_ot(p_orden);
 select * into o from public.ordenes_trabajo where id=p_orden for update;
 select * into b from privado.borradores_adicionales_ot where id=p_id and orden_id=p_orden for update;
 if not found then raise exception 'Adicional no encontrado en esta orden' using errcode='22023'; end if;
 if b.estado=destino and b.resuelta_por=auth.uid() and b.firmante=nombre and b.motivo=m and b.aprobadas=elegidas then return b.id; end if;
 if b.estado<>'enviada' or o.estado<>'esperando_aprobacion' or v.salida is not null or v.estado<>'en_proceso' then
   raise exception 'La solicitud ya no está pendiente' using errcode='22023';
 end if;
 select * into q from public.cotizaciones_erp where id=b.principal_id for share;
 if p_aprobar and (q.id is distinct from v.cotizacion_aprobada_id or q.revision is distinct from b.principal_revision
   or q.estado<>'aprobada' or b.vence<(now() at time zone 'America/Lima')::date) then
   raise exception 'La propuesta venció o cambió la principal; registra el rechazo' using errcode='22023';
 end if;
 if exists(select 1 from unnest(elegidas) x where not exists(select 1 from jsonb_array_elements(b.lineas) l where (l->>'orden')::int=x)) then
   raise exception 'Selección de líneas inválida' using errcode='22023';
 end if;
 update privado.borradores_adicionales_ot set estado=destino,resuelta=clock_timestamp(),resuelta_por=auth.uid(),
   firmante=nombre,motivo=m,aprobadas=elegidas where id=b.id;
 perform set_config('sefting.ot_nota','Respuesta a cotización adicional registrada',true);
 update public.ordenes_trabajo set estado=b.estado_previo,estado_desde=now() where id=p_orden;
 perform privado.registrar_evento_ot(p_orden,'cotizacion','Respuesta registrada: '||destino);
 return b.id;
end $$;
revoke all on function public.responder_adicional_ot_erp(uuid,uuid,boolean,integer[],text,text) from public,anon,authenticated,service_role;
grant execute on function public.responder_adicional_ot_erp(uuid,uuid,boolean,integer[],text,text) to authenticated;

create or replace function public.borradores_adicionales_ot_erp(p_orden uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or coalesce(privado.rol_sistema(),'') not in ('admin','vendedor') then
   raise exception 'Acceso denegado' using errcode='42501';
 end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'principal',b.principal_id,'revision',b.principal_revision,
   'creado',b.creado,'subtotal',b.subtotal,'igv',b.igv,'total',b.total,'lineas',b.lineas,
   'vigencia',b.vigencia,'condiciones',b.condiciones,'garantia',b.garantia,'estado',b.estado,'enviada',b.enviada,'vence',b.vence,'resuelta',b.resuelta,'firmante',b.firmante,'motivo',b.motivo,'aprobadas',b.aprobadas)
   order by b.creado desc,b.id) from privado.borradores_adicionales_ot b where b.orden_id=p_orden),'[]'::jsonb);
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
      ('20261207102500','aprobacion_adicionales_ot');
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
