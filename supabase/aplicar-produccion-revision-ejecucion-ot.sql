-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261211150000_revision_ejecucion_ot.sql … 20261211150000_revision_ejecucion_ot.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.conciliacion_creditos_proveedor_erp()') is not null) then
    raise exception 'Falta una migración anterior (20261210182000_conciliacion_creditos_proveedor). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.registrar_revision_ejecucion_ot_erp(uuid,uuid,jsonb,jsonb)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261211150000_revision_ejecucion_ot.sql
-- ---------------------------------------------------------------------

-- Ampliación PT-03/21/23/20: conservar revisión de líneas ejecutadas/diferidas.
-- Registro preliminar e inmutable: no autoriza ni crea venta, stock, cobro ni CPE.
create table privado.revisiones_ejecucion_ot (
 id uuid primary key,
 orden_id uuid not null references public.ordenes_trabajo(id),
 principal_id uuid not null references public.cotizaciones_erp(id),
 operador_id uuid not null references public.perfiles(id),
 registrada timestamptz not null default clock_timestamp(),
 alcance jsonb not null,
 decisiones jsonb not null,
 subtotal numeric(12,2) not null check(subtotal>=0),
 igv numeric(12,2) not null check(igv>=0),
 total numeric(12,2) not null check(total=subtotal+igv)
);
create index revisiones_ejecucion_orden_idx on privado.revisiones_ejecucion_ot(orden_id,registrada desc,id);
alter table privado.revisiones_ejecucion_ot enable row level security;
revoke all on privado.revisiones_ejecucion_ot from public,anon,authenticated,service_role;
create function privado.impedir_editar_revision_ejecucion() returns trigger
language plpgsql set search_path='' as $$
begin
 raise exception 'La revisión es inmutable; registra otra revisión' using errcode='22023';
end $$;
revoke all on function privado.impedir_editar_revision_ejecucion() from public,anon,authenticated,service_role;
create trigger impedir_editar_revision_ejecucion before update or delete on privado.revisiones_ejecucion_ot
for each row execute function privado.impedir_editar_revision_ejecucion();

create function public.registrar_revision_ejecucion_ot_erp(p_id uuid,p_orden uuid,p_alcance jsonb,p_decisiones jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 v public.visitas;
 o public.ordenes_trabajo;
 a jsonb;
 elecciones jsonb;
 anterior privado.revisiones_ejecucion_ot;
 base numeric;
 impuesto numeric;
 importe numeric;
begin
 if auth.uid() is null or privado.rol_sistema() is distinct from 'admin' then
  raise exception 'Acceso denegado' using errcode='42501';
 end if;
 if p_id is null or p_orden is null or jsonb_typeof(p_alcance) is distinct from 'object'
   or octet_length(p_alcance::text)>2000000 or jsonb_typeof(p_decisiones) is distinct from 'array' then
  raise exception 'Revisión inválida' using errcode='22023';
 end if;
 if jsonb_array_length(p_decisiones) not between 1 and 2000 or exists(
   select 1 from jsonb_array_elements(p_decisiones) x
   where jsonb_typeof(x) is distinct from 'object' or (x-array['clave','estado','motivo'])<>'{}'::jsonb
   or coalesce(length(x->>'clave'),0) not between 1 and 80
   or coalesce(x->>'estado','') not in ('realizada','diferida')
   or (x->>'estado'='diferida' and coalesce(length(btrim(x->>'motivo')),0) not between 3 and 240)
   or (x->>'estado'='realizada' and coalesce(btrim(x->>'motivo'),'')<>'')) then
  raise exception 'Confirma cada línea y el motivo de los diferimientos' using errcode='22023';
 end if;
 if jsonb_array_length(p_decisiones)<>(select count(distinct x->>'clave') from jsonb_array_elements(p_decisiones) x) then
  raise exception 'Líneas duplicadas' using errcode='22023';
 end if;
 select jsonb_agg(jsonb_build_object('clave',x->>'clave','estado',x->>'estado','motivo',
  case when x->>'estado'='diferida' then btrim(x->>'motivo') else null end) order by x->>'clave')
 into elecciones from jsonb_array_elements(p_decisiones) x;
 perform pg_advisory_xact_lock(hashtextextended('revision-ejecucion:'||p_id::text,0));
 v:=privado.bloquear_visita_de_ot(p_orden);
 select * into o from public.ordenes_trabajo where id=p_orden for update;
 select * into anterior from privado.revisiones_ejecucion_ot where id=p_id;
 if found then
  if anterior.orden_id=p_orden and anterior.operador_id=auth.uid() and anterior.alcance=p_alcance and anterior.decisiones=elecciones then return p_id; end if;
  raise exception 'Solicitud ya utilizada para otra revisión' using errcode='22023';
 end if;
 if o.estado<>'terminado' or v.estado<>'listo' or v.salida is not null or exists(
  select 1 from public.ventas_taller t where t.visita_id=v.id and t.anulada is null) then
  raise exception 'Requiere control de calidad aprobado y orden sin venta vigente' using errcode='22023';
 end if;
 a:=public.alcance_consolidado_ot_erp(p_orden);
 if a is null or a is distinct from p_alcance or (a->>'pendientes')::int<>0 or (a->>'obsoletos')::int<>0 then
  raise exception 'El alcance cambió o tiene autorizaciones pendientes; recarga la revisión' using errcode='22023';
 end if;
 if jsonb_array_length(elecciones)<>(select count(*) from jsonb_array_elements(a->'lineas') x where (x->>'autorizada')::boolean)
 or exists(select 1 from jsonb_array_elements(elecciones) e where not exists(
   select 1 from jsonb_array_elements(a->'lineas') l where l->>'clave'=e->>'clave' and (l->>'autorizada')::boolean)) then
  raise exception 'Confirma exactamente las líneas autorizadas' using errcode='22023';
 end if;
 select coalesce(sum((l->>'subtotal')::numeric),0),coalesce(sum((l->>'igv')::numeric),0),coalesce(sum((l->>'total')::numeric),0)
 into base,impuesto,importe from jsonb_array_elements(a->'lineas') l join jsonb_array_elements(elecciones) e on e->>'clave'=l->>'clave'
 where e->>'estado'='realizada' and (l->>'autorizada')::boolean;
 if base+impuesto<>importe or importe>9999999999.99 then raise exception 'Importes fuera de rango' using errcode='22023'; end if;
 insert into privado.revisiones_ejecucion_ot(id,orden_id,principal_id,operador_id,alcance,decisiones,subtotal,igv,total)
 values(p_id,p_orden,(a->>'principal')::uuid,auth.uid(),a,elecciones,base,impuesto,importe);
 perform privado.registrar_evento_ot(p_orden,'cotizacion','Revisión preliminar de ejecución registrada; no acredita venta');
 return p_id;
end $$;
revoke all on function public.registrar_revision_ejecucion_ot_erp(uuid,uuid,jsonb,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.registrar_revision_ejecucion_ot_erp(uuid,uuid,jsonb,jsonb) to authenticated;

create function public.historial_revision_ejecucion_ot_erp(p_orden uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare a jsonb;
begin
 if auth.uid() is null or coalesce(privado.rol_sistema(),'') not in ('admin','vendedor') then
  raise exception 'Acceso denegado' using errcode='42501';
 end if;
 a:=public.alcance_consolidado_ot_erp(p_orden);
 return jsonb_build_object('cantidad',(select count(*) from privado.revisiones_ejecucion_ot where orden_id=p_orden),
 'revisiones',coalesce((select jsonb_agg(jsonb_build_object(
  'id',r.id,'fecha',r.registrada,'operador',p.nombre,'vigente',coalesce(r.alcance=a,false)
    and not exists(select 1 from public.ventas_taller t join public.ordenes_trabajo o on o.visita_id=t.visita_id where o.id=p_orden and t.anulada is null),
  'subtotal',r.subtotal,'igv',r.igv,'total',r.total,
  'lineas', (select jsonb_agg(jsonb_build_object('clave',l->>'clave','descripcion',l->>'descripcion','estado',e->>'estado','motivo',e->>'motivo') order by l->>'clave')
    from jsonb_array_elements(r.alcance->'lineas') l join jsonb_array_elements(r.decisiones) e on e->>'clave'=l->>'clave'))
 order by r.registrada desc,r.id)
 from (select * from privado.revisiones_ejecucion_ot where orden_id=p_orden order by registrada desc,id limit 20) r join public.perfiles p on p.id=r.operador_id),'[]'::jsonb));
end $$;
revoke all on function public.historial_revision_ejecucion_ot_erp(uuid) from public,anon,authenticated,service_role;
grant execute on function public.historial_revision_ejecucion_ot_erp(uuid) to authenticated;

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
      ('20261211150000','revision_ejecucion_ot');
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
