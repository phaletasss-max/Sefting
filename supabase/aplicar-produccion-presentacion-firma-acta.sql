-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261216130000_presentacion_firma_acta.sql … 20261216130000_presentacion_firma_acta.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('privado.exigir_acta_ingreso_emitida()') is not null) then
    raise exception 'Falta una migración anterior (20261216120000_recepcion_preliminar). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.registrar_firmas_acta(uuid,text,jsonb,uuid)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261216130000_presentacion_firma_acta.sql
-- ---------------------------------------------------------------------

-- PT-20: acta firmada inmutable. El cliente firma un documento exacto, no uno reconstruido.
--   · Antes de firmar, el servidor genera el PDF vigente del acta y lo guarda (clave de servicio) en
--     privado.presentaciones_firma_acta con su SHA-256 y la huella del contenido del acta
--     (lo que conserva cada firma más todo lo demás que imprime el acta).
--   · La firma se registra con esa presentación en una sola transacción: la base rechaza la
--     presentación vencida (30 minutos), de otra acta, o si el acta cambió desde que se generó.
--   · Toda firma nueva exige su presentación; las firmas anteriores conservan presentacion_id
--     vacío y siguen mostrando la copia reconstruida (PT-20 anterior). No se inventa historia.
--   · Los bytes no se modifican ni se borran, y se verifican con su SHA-256 al descargarlos.
-- No es firma digital cualificada: acredita qué documento exacto se mostró y quién registró
-- la firma, no el consentimiento criptográfico del firmante.

-- Contenido firmable de un acta: el mismo que conserva privado.versiones_firma_acta.
create function privado.contenido_firma_acta(p_acta uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
 a public.actas;
 v public.visitas;
 contexto jsonb;
 acta jsonb;
 fotos jsonb;
 refs jsonb;
 detalle jsonb;
begin
 select * into strict a from public.actas where id=p_acta;
 select * into strict v from public.visitas where id=a.visita_id;
 contexto:=public.acta_visita_erp(a.visita_id);
 if contexto is null then raise exception 'No se pudo conservar el contexto de firma' using errcode='22023'; end if;
 select x into strict acta from jsonb_array_elements(contexto->'actas') x where x->>'tipo'=a.tipo;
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
 return jsonb_build_object('contexto',contexto,'fotos',fotos,'referencias',refs);
end $$;
revoke all on function privado.contenido_firma_acta(uuid) from public,anon,authenticated,service_role;

-- Huella de todo lo que imprime el acta: el contenido firmable más la hora de emisión, las
-- firmas vigentes, la aprobación de la cotización y la venta con su comprobante. Si cualquiera
-- cambia entre generar el documento y firmarlo, la firma se rechaza.
create function privado.huella_contenido_acta(p_acta uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
 a public.actas;
 v public.visitas;
 extra jsonb;
begin
 select * into strict a from public.actas where id=p_acta;
 select * into strict v from public.visitas where id=a.visita_id;
 extra:=jsonb_build_object(
  'revisada_en',a.revisada_en,
  'firmas',coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'firmante',f.firmante,'nombre',f.nombre,
     'documento',f.documento,'calidad',f.calidad,'ruta',f.ruta,'bytes',f.bytes,'registrada',f.registrada)
     order by f.registrada,f.id) from public.firmas_acta f where f.acta_id=a.id and f.anulada is null),'[]'::jsonb),
  'aprobacion',(select jsonb_build_object('en',q.aprobada_en,'nombre',q.aprobada_nombre,'medio',q.aprobada_medio)
     from public.cotizaciones_erp q where q.id=v.cotizacion_aprobada_id),
  'cotizacion_anterior',(select c.id from public.cotizaciones c where c.visita_id=v.id order by c.id limit 1),
  'venta',case when a.tipo='salida' then (select public.documento_venta_erp(t.id) from public.ventas_taller t
     where t.visita_id=v.id and t.anulada is null order by t.id limit 1) end);
 return encode(sha256(convert_to(jsonb_build_object('contenido',privado.contenido_firma_acta(p_acta),
  'impresion',extra)::text,'UTF8')),'hex');
end $$;
revoke all on function privado.huella_contenido_acta(uuid) from public,anon,authenticated,service_role;

-- La copia por firma usa el mismo cálculo (resultado idéntico al de 20261211182000).
create or replace function privado.capturar_version_firma_acta() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 a public.actas;
 c jsonb;
begin
 select * into strict a from public.actas where id=new.acta_id;
 c:=privado.contenido_firma_acta(a.id);
 insert into privado.versiones_firma_acta(firma_id,acta_id,visita_id,tipo,contexto,firma,fotos,referencias)
 values(new.id,a.id,a.visita_id,a.tipo,c->'contexto',jsonb_build_object('id',new.id,'firmante',new.firmante,
  'nombre',new.nombre,'documento',new.documento,'calidad',new.calidad,'ruta',new.ruta,'bytes',new.bytes,
  'registrada',new.registrada,'registrada_por',new.registrada_por),c->'fotos',c->'referencias');
 return new;
end $$;
revoke all on function privado.capturar_version_firma_acta() from public,anon,authenticated,service_role;

create table privado.presentaciones_firma_acta (
 id uuid primary key default gen_random_uuid(),
 acta_id uuid not null references public.actas(id),
 visita_id uuid not null references public.visitas(id),
 tipo text not null check (tipo in ('ingreso','salida')),
 pdf bytea not null check (octet_length(pdf) between 5 and 8388608),
 sha256 text not null check (sha256 = encode(sha256(pdf),'hex')),
 contenido_sha256 text not null check (contenido_sha256 ~ '^[0-9a-f]{64}$'),
 registrada timestamptz not null default clock_timestamp(),
 registrada_por uuid not null references public.perfiles(id)
);
create index presentaciones_firma_acta_acta on privado.presentaciones_firma_acta(acta_id, registrada desc);
alter table privado.presentaciones_firma_acta enable row level security;
revoke all on privado.presentaciones_firma_acta from public,anon,authenticated,service_role;

create function privado.impedir_editar_presentacion_firma() returns trigger
language plpgsql set search_path = '' as $$
begin
 raise exception 'El documento presentado para firmar es inmutable' using errcode='22023';
end $$;
revoke all on function privado.impedir_editar_presentacion_firma() from public,anon,authenticated,service_role;
create trigger impedir_editar_presentacion_firma before update or delete on privado.presentaciones_firma_acta
 for each row execute function privado.impedir_editar_presentacion_firma();

alter table public.firmas_acta add column presentacion_id uuid references privado.presentaciones_firma_acta(id);

-- Toda firma nueva se registra sobre su documento presentado (lo fija registrar_firmas_acta).
create function privado.exigir_presentacion_firma() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
 v_presentacion uuid := nullif(current_setting('sefting.presentacion_firma', true), '')::uuid;
begin
 if v_presentacion is null or not exists (
   select 1 from privado.presentaciones_firma_acta p where p.id = v_presentacion and p.acta_id = new.acta_id) then
  raise exception 'Genera el documento a firmar y fírmalo sobre ese documento' using errcode = '22023';
 end if;
 new.presentacion_id := v_presentacion;
 return new;
end $$;
revoke all on function privado.exigir_presentacion_firma() from public,anon,authenticated,service_role;
create trigger exigir_presentacion_firma before insert on public.firmas_acta
 for each row execute function privado.exigir_presentacion_firma();

-- Huella del contenido vigente: el servidor la lee antes de generar el PDF.
create function public.huella_acta_firma_erp(p_visita uuid, p_tipo text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
 v_acta uuid;
begin
 if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
  raise exception 'Acceso denegado' using errcode = '42501';
 end if;
 select a.id into v_acta from public.actas a where a.visita_id = p_visita and a.tipo = p_tipo;
 if not found then raise exception 'Acta no encontrada' using errcode = '22023'; end if;
 return privado.huella_contenido_acta(v_acta);
end $$;
revoke all on function public.huella_acta_firma_erp(uuid, text) from public,anon,authenticated,service_role;
grant execute on function public.huella_acta_firma_erp(uuid, text) to authenticated;

-- Guarda el PDF exacto que se mostrará al firmante. Solo lo llama el servidor de la app con la
-- clave de servicio, después de generar el PDF él mismo: un usuario no puede subir otro PDF.
-- El servidor comprueba la huella del contenido antes y después de generarlo; la firma vuelve a
-- compararla con el acta vigente.
create function public.presentar_acta_firma_servicio(p_visita uuid, p_tipo text, p_actor uuid,
 p_pdf text, p_sha256 text, p_contenido text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 a public.actas;
 bytes_pdf bytea;
 p privado.presentaciones_firma_acta;
begin
 if not exists (select 1 from public.perfiles where id = p_actor and activo
   and rol in ('admin', 'vendedor') and not debe_cambiar_password) then
  raise exception 'Acceso denegado' using errcode = '42501';
 end if;
 if p_tipo is null or p_tipo not in ('ingreso', 'salida') then
  raise exception 'Tipo de acta inválido' using errcode = '22023';
 end if;
 select * into a from public.actas where visita_id = p_visita and tipo = p_tipo for update;
 if not found then raise exception 'Acta no encontrada' using errcode = '22023'; end if;
 if a.tipo = 'ingreso' and a.revision = '{}'::jsonb then
  raise exception 'El acta de ingreso se firma cuando se emite, después de la autorización del cliente' using errcode = '22023';
 end if;
 if p_pdf is null or length(p_pdf) > 11184812 or coalesce(p_sha256, '') !~ '^[0-9a-f]{64}$'
   or coalesce(p_contenido, '') !~ '^[0-9a-f]{64}$' then
  raise exception 'Documento inválido' using errcode = '22023';
 end if;
 bytes_pdf := decode(p_pdf, 'base64');
 if octet_length(bytes_pdf) not between 5 and 8388608
   or substring(bytes_pdf from 1 for 5) <> convert_to('%PDF-', 'UTF8')
   or encode(sha256(bytes_pdf), 'hex') <> p_sha256 then
  raise exception 'Integridad del documento inválida' using errcode = '22023';
 end if;
 insert into privado.presentaciones_firma_acta(acta_id, visita_id, tipo, pdf, sha256, contenido_sha256, registrada_por)
 values (a.id, a.visita_id, a.tipo, bytes_pdf, p_sha256, p_contenido, p_actor)
 returning * into p;
 return jsonb_build_object('id', p.id, 'sha256', p.sha256, 'registrada', p.registrada, 'bytes', octet_length(p.pdf));
end $$;
revoke all on function public.presentar_acta_firma_servicio(uuid, text, uuid, text, text, text) from public,anon,authenticated,service_role;
grant execute on function public.presentar_acta_firma_servicio(uuid, text, uuid, text, text, text) to service_role;

-- Firma sobre el documento presentado, en una sola transacción.
create function public.registrar_firmas_acta(p_visita uuid, p_tipo text, p_firmas jsonb, p_presentacion uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
 a public.actas;
 p privado.presentaciones_firma_acta;
 v_total integer;
begin
 if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
  raise exception 'Acceso denegado' using errcode = '42501';
 end if;
 if p_tipo is null or p_tipo not in ('ingreso', 'salida') then
  raise exception 'Tipo de acta inválido' using errcode = '22023';
 end if;
 select * into a from public.actas where visita_id = p_visita and tipo = p_tipo for update;
 if not found then raise exception 'Acta no encontrada' using errcode = '22023'; end if;
 if jsonb_typeof(p_firmas) is distinct from 'array' or jsonb_array_length(p_firmas) = 0 then
  raise exception 'Dibuja al menos una firma' using errcode = '22023';
 end if;
 select * into p from privado.presentaciones_firma_acta where id = p_presentacion;
 if not found or p.acta_id <> a.id then
  raise exception 'El documento presentado no corresponde a esta acta' using errcode = '22023';
 end if;
 if p.registrada_por <> auth.uid() then
  raise exception 'Firma sobre el documento que preparaste tú; vuelve a generarlo' using errcode = '22023';
 end if;
 if p.registrada < clock_timestamp() - interval '30 minutes' then
  raise exception 'El documento presentado venció; vuelve a generarlo' using errcode = '22023';
 end if;
 if p.contenido_sha256 <> privado.huella_contenido_acta(a.id) then
  raise exception 'El acta cambió después de generar el documento; vuelve a generarlo y muéstralo al firmante' using errcode = '22023';
 end if;
 perform set_config('sefting.presentacion_firma', p.id::text, true);
 v_total := privado.registrar_firmas(a.id, p_firmas);
 perform set_config('sefting.presentacion_firma', '', true);
 return v_total;
end $$;
revoke all on function public.registrar_firmas_acta(uuid, text, jsonb, uuid) from public,anon,authenticated,service_role;
grant execute on function public.registrar_firmas_acta(uuid, text, jsonb, uuid) to authenticated;

-- La versión anterior, sin documento presentado, ya no registra firmas.
create or replace function public.registrar_firmas_acta(p_visita uuid, p_tipo text, p_firmas jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
begin
 if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
  raise exception 'Acceso denegado' using errcode = '42501';
 end if;
 raise exception 'Genera el documento a firmar y fírmalo sobre ese documento' using errcode = '22023';
end $$;

-- Descarga del documento exacto presentado, verificado con su huella.
create function public.presentacion_firma_acta_erp(p_presentacion uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
 p privado.presentaciones_firma_acta;
begin
 if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor', 'caja') then
  raise exception 'Acceso denegado' using errcode = '42501';
 end if;
 select * into p from privado.presentaciones_firma_acta where id = p_presentacion;
 if not found then return null; end if;
 if encode(sha256(p.pdf), 'hex') <> p.sha256 then
  raise exception 'La huella del documento no coincide' using errcode = '22023';
 end if;
 return jsonb_build_object('id', p.id, 'visita', p.visita_id, 'tipo', p.tipo, 'sha256', p.sha256,
  'registrada', p.registrada, 'pdf', replace(encode(p.pdf, 'base64'), chr(10), ''));
end $$;
revoke all on function public.presentacion_firma_acta_erp(uuid) from public,anon,authenticated,service_role;
grant execute on function public.presentacion_firma_acta_erp(uuid) to authenticated;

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
      ('20261216130000','presentacion_firma_acta');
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
