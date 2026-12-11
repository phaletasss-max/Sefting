-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261211182000_snapshot_firma_acta.sql … 20261211182000_snapshot_firma_acta.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.confirmar_devolucion_parcial_banco_erp(uuid,uuid,text,boolean)') is not null) then
    raise exception 'Falta una migración anterior (20261211180000_reembolso_parcial_banco). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.versiones_firma_acta_erp(uuid,text)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261211182000_snapshot_firma_acta.sql
-- ---------------------------------------------------------------------

-- PT-16/20: una copia inmutable por registro de firma, no una firma criptográfica.
-- No se reconstruye el pasado; las imágenes se identifican por referencia, no se copian.
create table privado.versiones_firma_acta (
 firma_id uuid primary key references public.firmas_acta(id),
 acta_id uuid not null references public.actas(id),
 visita_id uuid not null references public.visitas(id),
 tipo text not null check(tipo in ('ingreso','salida')),
 registrada timestamptz not null default clock_timestamp(),
 contexto jsonb not null check(jsonb_typeof(contexto)='object'),
 firma jsonb not null check(jsonb_typeof(firma)='object'),
 fotos jsonb not null check(jsonb_typeof(fotos)='array'),
 referencias jsonb not null check(jsonb_typeof(referencias)='object')
);
create index versiones_firma_acta_visita on privado.versiones_firma_acta(visita_id,tipo,registrada desc,firma_id);
alter table privado.versiones_firma_acta enable row level security;
revoke all on privado.versiones_firma_acta from public,anon,authenticated,service_role;
create function privado.impedir_editar_version_firma_acta() returns trigger
language plpgsql set search_path='' as $$
begin
 raise exception 'La versión de datos de firma es inmutable' using errcode='22023';
end $$;
revoke all on function privado.impedir_editar_version_firma_acta() from public,anon,authenticated,service_role;
create trigger impedir_editar_version_firma_acta before update or delete on privado.versiones_firma_acta
for each row execute function privado.impedir_editar_version_firma_acta();

create function privado.capturar_version_firma_acta() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 a public.actas;
 v public.visitas;
 contexto jsonb;
 acta jsonb;
 fotos jsonb;
 refs jsonb;
 detalle jsonb;
begin
 select * into strict a from public.actas where id=new.acta_id;
 select * into strict v from public.visitas where id=a.visita_id;
 contexto:=public.acta_visita_erp(a.visita_id);
 select x into strict acta from jsonb_array_elements(contexto->'actas') x where x->>'tipo'=a.tipo;
 if contexto is null then raise exception 'No se pudo conservar el contexto de firma' using errcode='22023'; end if;
 contexto:=jsonb_build_object('visita',contexto->'visita','empresa',contexto->'empresa',
  'cliente',contexto->'cliente','vehiculo',contexto->'vehiculo','actas',jsonb_build_array(acta),
  'cotizacion',contexto->'cotizacion','orden',contexto->'orden','trabajos','[]'::jsonb);
 select jsonb_build_object('acta',a.id,'orden',o.codigo,'motivo_ingreso',o.motivo_ingreso,
   'problemas_reportados',o.problemas_reportados,'cotizacion',q.codigo,'version_cotizacion',q.version,
   'cotizacion_id',v.cotizacion_aprobada_id)
 into refs
 from (select 1) base
 left join public.ordenes_trabajo o on o.visita_id=v.id
 left join public.cotizaciones_erp q on q.id=v.cotizacion_aprobada_id;
 if a.tipo='salida' then
  detalle:=public.detalle_entrega_acta_erp(v.id);
  refs:=refs||jsonb_build_object('detalle_entrega',detalle);
  -- Solo se certifican líneas ya conservadas al entregar, nunca una cotización.
  contexto:=jsonb_set(contexto,'{trabajos}',coalesce(detalle->'lineas','[]'::jsonb));
  contexto:=contexto||jsonb_build_object('piezas_retiradas',coalesce((
    select jsonb_agg(jsonb_build_object('descripcion',p.descripcion,'cantidad',p.cantidad,
      'unidad',p.unidad,'cliente_se_lleva',p.cliente_se_lleva) order by p.registrada,p.id)
    from public.ot_piezas_retiradas p join public.ordenes_trabajo o on o.id=p.orden_id
    where o.visita_id=v.id and p.anulada is null),'[]'::jsonb));
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',f.id,'momento',f.momento,'tipo',f.tipo,
  'ruta',f.ruta,'bytes',f.bytes,'nota',f.nota,'registrada',f.registrada)
  order by f.registrada,f.id),'[]'::jsonb) into fotos
 from public.fotos_visita f where f.visita_id=v.id and f.anulada is null
   and (f.momento='ingreso' or (a.tipo='salida' and f.momento='salida'));
 insert into privado.versiones_firma_acta(firma_id,acta_id,visita_id,tipo,contexto,firma,fotos,referencias)
 values(new.id,a.id,v.id,a.tipo,contexto,jsonb_build_object('id',new.id,'firmante',new.firmante,
  'nombre',new.nombre,'documento',new.documento,'calidad',new.calidad,'ruta',new.ruta,'bytes',new.bytes,
  'registrada',new.registrada,'registrada_por',new.registrada_por),fotos,refs);
 return new;
end $$;
revoke all on function privado.capturar_version_firma_acta() from public,anon,authenticated,service_role;
create trigger capturar_version_firma_acta after insert on public.firmas_acta
for each row execute function privado.capturar_version_firma_acta();

create function public.versiones_firma_acta_erp(p_visita uuid,p_tipo text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or coalesce(privado.rol_sistema(),'') not in ('admin','vendedor','caja') then
  raise exception 'Acceso denegado' using errcode='42501';
 end if;
 if p_tipo is null or p_tipo not in ('ingreso','salida') then
  raise exception 'Tipo de acta inválido' using errcode='22023';
 end if;
 return coalesce((select jsonb_agg(jsonb_build_object('firma_id',x.firma_id,'acta_id',x.acta_id,
  'registrada',x.registrada,'contexto',x.contexto,'firma',x.firma,'fotos',x.fotos,'referencias',x.referencias,
  'anulada',f.anulada,'motivo_anulacion',f.motivo_anulacion) order by x.registrada desc,x.firma_id)
 from (select * from privado.versiones_firma_acta where visita_id=p_visita and tipo=p_tipo
       order by registrada desc,firma_id limit 50) x join public.firmas_acta f on f.id=x.firma_id),'[]'::jsonb);
end $$;
revoke all on function public.versiones_firma_acta_erp(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.versiones_firma_acta_erp(uuid,text) to authenticated;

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
      ('20261211182000','snapshot_firma_acta');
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
