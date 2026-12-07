-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261207102000_autorizacion_descuentos_cotizacion.sql … 20261207102000_autorizacion_descuentos_cotizacion.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regclass('public.acumulado_devolucion_erp') is not null) then
    raise exception 'Falta una migración anterior (20261207101900_devoluciones_parciales_sucesivas). Aplica primero las migraciones previas.';
  end if;
  if to_regclass('privado.autorizaciones_descuento_cotizacion') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207102000_autorizacion_descuentos_cotizacion.sql
-- ---------------------------------------------------------------------

-- PT-29.1/.2: autorización de descuento en cotización, separada del consentimiento del cliente.
-- Se usa el parámetro general existente y el límite individual del vendedor.
-- NULL conserva la semántica de ausencia de límite general; instalaciones nuevas: 10%.
alter table public.parametros_erp alter column descuento_maximo_porcentaje set default 10;

create table privado.autorizaciones_descuento_cotizacion (
  id uuid primary key default gen_random_uuid(),
  cotizacion_id uuid not null references public.cotizaciones_erp(id),
  revision integer not null check(revision>0),
  huella jsonb not null,
  estado text not null default 'pendiente' check(estado in ('pendiente','aprobada','rechazada')),
  solicitado_por uuid not null references public.perfiles(id),
  solicitado_en timestamptz not null default now(),
  motivo_solicitud text not null check(length(motivo_solicitud) between 3 and 240),
  resuelto_por uuid references public.perfiles(id),
  resuelto_en timestamptz,
  motivo_resolucion text check(length(motivo_resolucion) between 3 and 240),
  unique(cotizacion_id,revision),
  check((estado='pendiente' and resuelto_por is null and resuelto_en is null and motivo_resolucion is null)
    or (estado<>'pendiente' and resuelto_por is not null and resuelto_en is not null and motivo_resolucion is not null))
);
alter table privado.autorizaciones_descuento_cotizacion enable row level security;
revoke all on privado.autorizaciones_descuento_cotizacion from public,anon,authenticated,service_role;

-- El bruto comercial de catálogo usa el mayor entre precio de línea y precio minorista vigente.
-- Las líneas libres carecen de referencia de catálogo: solo se mide su descuento explícito.
-- Se compara tanto cada línea como la cotización completa, sin redondear el cociente de control.
create function privado.huella_descuento_cotizacion(p_cotizacion uuid)
returns jsonb language sql stable set search_path='' as $$
  with q as (
    select c.id,c.revision,c.vendedor_id,
      least(coalesce(p.descuento_maximo_porcentaje,100),
        case when u.rol='vendedor' then u.max_descuento else 100 end) as tope
    from public.cotizaciones_erp c
    cross join public.parametros_erp p
    left join public.perfiles u on u.id=c.vendedor_id
    where c.id=p_cotizacion
  ), l as (
    select i.id,i.orden,i.cantidad,i.precio_unitario,i.descuento,i.total,
      round(i.cantidad*greatest(i.precio_unitario,coalesce(p.precio_minorista,0)),2) as bruto
    from public.cotizacion_lineas_erp i
    left join public.productos p on p.legacy_id=i.producto_id
    where i.cotizacion_id=p_cotizacion and i.retirada_en is null
  ), t as (
    select coalesce(sum(bruto),0) as bruto,coalesce(sum(bruto-total),0) as descuento,
      coalesce(max(case when bruto>0 then (bruto-total)*100/bruto else 0 end),0) as max_linea,
      coalesce(jsonb_agg(to_jsonb(l) order by orden,id),'[]'::jsonb) as lineas
    from l
  )
  select jsonb_build_object('revision',q.revision,'tope',q.tope,'bruto',t.bruto,'descuento',t.descuento,
    'porcentaje',case when t.bruto>0 then round(t.descuento*100/t.bruto,4) else 0 end,
    'max_linea',round(t.max_linea,4),'requiere',t.max_linea>q.tope or t.descuento*100>t.bruto*q.tope,
    'lineas',t.lineas)
  from q cross join t
$$;
revoke all on function privado.huella_descuento_cotizacion(uuid) from public,anon,authenticated,service_role;

create function public.estado_descuento_cotizacion(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  h jsonb;
  a privado.autorizaciones_descuento_cotizacion;
begin
  if auth.uid() is null or coalesce(privado.rol_sistema(),'') not in ('admin','vendedor','caja') then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  h:=privado.huella_descuento_cotizacion(p_id);
  if h is null then raise exception 'Cotización no encontrada' using errcode='22023'; end if;
  select * into a from privado.autorizaciones_descuento_cotizacion
    where cotizacion_id=p_id and revision=(h->>'revision')::int;
  return (h-'lineas')||jsonb_build_object('autorizacion_id',a.id,
    'estado',case when a.id is null then 'sin_solicitud' when a.huella is distinct from h then 'obsoleta' else a.estado end,
    'motivo',a.motivo_resolucion);
end $$;
revoke all on function public.estado_descuento_cotizacion(uuid) from public,anon,authenticated,service_role;
grant execute on function public.estado_descuento_cotizacion(uuid) to authenticated;

create function public.solicitar_descuento_cotizacion(p_id uuid,p_motivo text) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  q public.cotizaciones_erp;
  h jsonb;
  a privado.autorizaciones_descuento_cotizacion;
  motivo text:=btrim(coalesce(p_motivo,''));
begin
  if auth.uid() is null or coalesce(privado.rol_sistema(),'') not in ('admin','vendedor') then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  if length(motivo) not between 3 and 240 then raise exception 'Escribe el motivo del descuento' using errcode='22023'; end if;
  q:=privado.bloquear_cotizacion_comercial(p_id);
  if q.estado<>'borrador' then raise exception 'Solo se autoriza un borrador' using errcode='22023'; end if;
  h:=privado.huella_descuento_cotizacion(p_id);
  if h is null or (h->>'requiere')::boolean is distinct from true then raise exception 'No requiere autorización de descuento' using errcode='22023'; end if;
  select * into a from privado.autorizaciones_descuento_cotizacion where cotizacion_id=p_id and revision=q.revision;
  if found then
    if a.huella is not distinct from h and a.solicitado_por=auth.uid() and a.motivo_solicitud=motivo then return a.id; end if;
    raise exception 'La revisión ya tiene una solicitud; edita el borrador si necesitas otra' using errcode='22023';
  end if;
  insert into privado.autorizaciones_descuento_cotizacion(cotizacion_id,revision,huella,solicitado_por,motivo_solicitud)
    values(p_id,q.revision,h,auth.uid(),motivo) returning id into a.id;
  return a.id;
end $$;
revoke all on function public.solicitar_descuento_cotizacion(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.solicitar_descuento_cotizacion(uuid,text) to authenticated;

create function public.resolver_descuento_cotizacion(p_id uuid,p_autorizacion uuid,p_aprobar boolean,p_motivo text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  q public.cotizaciones_erp;
  a privado.autorizaciones_descuento_cotizacion;
  h jsonb;
  motivo text:=btrim(coalesce(p_motivo,''));
  resultado text:=case when p_aprobar then 'aprobada' else 'rechazada' end;
begin
  if auth.uid() is null or privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  perform privado.exigir_permiso('descuento.autorizar');
  if p_aprobar is null or length(motivo) not between 3 and 240 then raise exception 'Indica decisión y motivo' using errcode='22023'; end if;
  q:=privado.bloquear_cotizacion_comercial(p_id);
  select * into a from privado.autorizaciones_descuento_cotizacion where id=p_autorizacion
    and cotizacion_id=p_id and revision=q.revision for update;
  if not found or q.estado<>'borrador' then raise exception 'La solicitud ya no corresponde al borrador vigente' using errcode='22023'; end if;
  h:=privado.huella_descuento_cotizacion(p_id);
  if a.huella is distinct from h then raise exception 'Cambió el importe o el tope; revisa el borrador' using errcode='22023'; end if;
  if a.estado<>'pendiente' then
    if a.estado=resultado and a.resuelto_por=auth.uid() and a.motivo_resolucion=motivo then return a.id; end if;
    raise exception 'La decisión ya fue registrada' using errcode='22023';
  end if;
  update privado.autorizaciones_descuento_cotizacion set estado=resultado,resuelto_por=auth.uid(),resuelto_en=clock_timestamp(),motivo_resolucion=motivo where id=a.id;
  return a.id;
end $$;
revoke all on function public.resolver_descuento_cotizacion(uuid,uuid,boolean,text) from public,anon,authenticated,service_role;
grant execute on function public.resolver_descuento_cotizacion(uuid,uuid,boolean,text) to authenticated;

-- Verificación en DB, incluso si se invoca el RPC de envío directamente.
-- Los borradores se evalúan con el tope vigente y las cotizaciones ya enviadas conservan su historial.
create function privado.exigir_descuento_cotizacion() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  h jsonb;
begin
  if old.estado<>'borrador' or new.estado<>'enviada' or old.presupuesto_global then return new; end if;
  perform 1 from public.parametros_erp where unica for share;
  h:=privado.huella_descuento_cotizacion(old.id);
  if h is null then raise exception 'No se pudo verificar el límite de descuento' using errcode='22023'; end if;
  if (h->>'requiere')::boolean and not exists(select 1 from privado.autorizaciones_descuento_cotizacion a
    where a.cotizacion_id=old.id and a.revision=old.revision and a.estado='aprobada' and a.huella=h) then
    raise exception 'El descuento requiere autorización de administración antes de enviar' using errcode='22023';
  end if;
  return new;
end $$;
revoke all on function privado.exigir_descuento_cotizacion() from public,anon,authenticated,service_role;
create trigger exigir_descuento_cotizacion before update of estado on public.cotizaciones_erp
  for each row execute function privado.exigir_descuento_cotizacion();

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
      ('20261207102000','autorizacion_descuentos_cotizacion');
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
