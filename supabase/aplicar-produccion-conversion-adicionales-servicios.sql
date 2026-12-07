-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261207102700_conversion_adicionales_servicios.sql … 20261207102700_conversion_adicionales_servicios.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regclass('privado.control_adicionales_ot') is not null) then
    raise exception 'Falta una migración anterior (20261207102600_alcance_consolidado_ot). Aplica primero las migraciones previas.';
  end if;
  if to_regclass('privado.cierres_adicionales_ot') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207102700_conversion_adicionales_servicios.sql
-- ---------------------------------------------------------------------

-- PT-24.1: primer cierre consolidado transaccional, solo servicios PEN con IGV exacto.
-- No activar control_adicionales_ot en producción: faltan repuestos, documentos fiscales y anulación.
create table privado.cierres_adicionales_ot (
  id uuid primary key,
  orden_id uuid not null unique references public.ordenes_trabajo(id),
  visita_id uuid not null unique references public.visitas(id),
  principal_id uuid not null references public.cotizaciones_erp(id),
  principal_revision integer not null,
  venta_id uuid not null unique references public.ventas_taller(id) deferrable initially deferred,
  operador_id uuid not null references public.perfiles(id),
  decisiones jsonb not null,
  alcance jsonb not null,
  registrada timestamptz not null default now()
);
create table privado.cierres_adicionales_lineas_ot (
  cierre_id uuid not null references privado.cierres_adicionales_ot(id),
  clave text not null,
  documento_id uuid not null,
  origen text not null check(origen in ('principal','adicional')),
  item_id uuid unique references public.ventas_taller_items(id),
  estado text not null check(estado in ('realizada','diferida')),
  motivo text,
  primary key(cierre_id,clave),
  check((estado='realizada' and item_id is not null and motivo is null)
     or (estado='diferida' and item_id is null and length(motivo) between 3 and 240))
);
alter table privado.cierres_adicionales_ot enable row level security;
alter table privado.cierres_adicionales_lineas_ot enable row level security;
revoke all on privado.cierres_adicionales_ot,privado.cierres_adicionales_lineas_ot from public,anon,authenticated,service_role;

create or replace function privado.proteger_venta_adicional_ot() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.visita_id is not null then
    perform 1 from public.visitas where id=new.visita_id for no key update;
    if exists(select 1 from privado.borradores_adicionales_ot b
      join public.ordenes_trabajo o on o.id=b.orden_id where o.visita_id=new.visita_id
      and b.estado in ('enviada','aprobada'))
      and not exists(select 1 from privado.cierres_adicionales_ot c where c.venta_id=new.id and c.visita_id=new.visita_id and c.principal_id=new.cotizacion_id) then
      raise exception 'La orden tiene adicionales: requiere conversión consolidada' using errcode='22023';
    end if;
  end if;
  return new;
end $$;


create function public.convertir_adicionales_servicios_erp(p_id uuid,p_orden uuid,p_decisiones jsonb) returns uuid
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
 if exists(select 1 from public.consumos_ot_erp where orden_id=p_orden)
   or exists(select 1 from jsonb_array_elements(a->'lineas') x where (x->>'autorizada')::boolean and x->>'tipo'='almacenable') then
   raise exception 'Este cierre solo admite servicios sin consumos; falta conciliación individual de repuestos' using errcode='22023';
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
     values(venta,posicion,'servicio',btrim(l->>'descripcion'),(l->>'cantidad')::numeric,round((l->>'subtotal')::numeric/(l->>'cantidad')::numeric,2))
     returning id into item;
   end if;
   insert into privado.cierres_adicionales_lineas_ot(cierre_id,clave,documento_id,origen,item_id,estado,motivo)
   values(p_id,l->>'clave',(l->>'documento')::uuid,l->>'origen',item,d->>'estado',d->>'motivo');
 end loop;
 if (select coalesce(sum(subtotal),0) from public.ventas_taller_items where venta_id=venta)<>base then
   raise exception 'Detalle de venta no conciliado' using errcode='22023';
 end if;
 update public.cotizaciones_erp set estado='convertida',venta_id=venta,revision=revision+1 where id=q.id;
 perform privado.registrar_evento_ot(p_orden,'cotizacion','Cierre comercial consolidado de servicios');
 return venta;
end $$;
revoke all on function public.convertir_adicionales_servicios_erp(uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.convertir_adicionales_servicios_erp(uuid,uuid,jsonb) to authenticated;

-- No permitir flujos antiguos sobre una venta consolidada hasta integrar reversión y CPE.
create function privado.proteger_cierre_adicional_ot() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_id uuid;
begin
 if tg_table_name='ventas_taller' then v_id:=old.id; else v_id:=new.venta_id; end if;
 if exists(select 1 from privado.cierres_adicionales_ot where venta_id=v_id) then
   raise exception 'La venta consolidada requiere flujo específico de reversión o emisión fiscal' using errcode='22023';
 end if;
 return new;
end $$;
create trigger proteger_cierre_adicional_ot before update of anulada,moneda,subtotal,igv on public.ventas_taller
 for each row execute function privado.proteger_cierre_adicional_ot();
create trigger proteger_cpe_adicional_ot before insert on public.cpe_ventas_erp
 for each row execute function privado.proteger_cierre_adicional_ot();
revoke all on function privado.proteger_cierre_adicional_ot() from public,anon,authenticated,service_role;

create function public.cierre_adicional_ot_erp(p_orden uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or coalesce(privado.rol_sistema(),'') not in ('admin','vendedor','caja') then
   raise exception 'Acceso denegado' using errcode='42501';
 end if;
 return (select jsonb_build_object('venta',c.venta_id,'registrada',c.registrada,'decisiones',c.decisiones,
   'subtotal',v.subtotal,'igv',v.igv,'total',v.total) from privado.cierres_adicionales_ot c
   join public.ventas_taller v on v.id=c.venta_id where c.orden_id=p_orden);
end $$;
revoke all on function public.cierre_adicional_ot_erp(uuid) from public,anon,authenticated,service_role;
grant execute on function public.cierre_adicional_ot_erp(uuid) to authenticated;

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
      ('20261207102700','conversion_adicionales_servicios');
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
