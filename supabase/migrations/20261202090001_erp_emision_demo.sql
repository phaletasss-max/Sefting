-- Sandbox ONLY. A demo response is never a fiscal acceptance in production.
begin;
create table public.series_cpe_demo (
 id uuid primary key default gen_random_uuid(), emisor_ruc text not null, tipo text not null check(tipo in ('01','03')),
 serie text not null, ultimo integer not null default 0 check(ultimo between 0 and 99999999),
 unique(emisor_ruc,tipo,serie),check((tipo='01' and serie ~ '^F[A-Z0-9]{3}$') or (tipo='03' and serie ~ '^B[A-Z0-9]{3}$'))
);
create table public.emisiones_cpe_demo (
 id uuid primary key default gen_random_uuid(), preparacion_id uuid not null unique references public.preparaciones_cpe(id),
 serie_id uuid not null references public.series_cpe_demo(id), numero integer not null check(numero between 1 and 99999999),
 estado text not null default 'pendiente_consulta' check(estado in ('pendiente_consulta','aceptado_demo')),
 payload jsonb not null, actor_id uuid not null references public.perfiles(id), fecha timestamptz not null default now(),
 unique(serie_id,numero)
);
create table public.respuestas_cpe_demo (
 id uuid primary key default gen_random_uuid(), emision_id uuid not null references public.emisiones_cpe_demo(id),
 operacion text not null check(operacion in ('generar_comprobante','consultar_comprobante')),
 http_status integer not null check(http_status between 0 and 599), respuesta jsonb not null,
 aceptada_demo boolean not null, fecha timestamptz not null default now()
);
do $f$ declare t text; begin
 foreach t in array array['series_cpe_demo','emisiones_cpe_demo','respuestas_cpe_demo'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated,service_role',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create policy admin_demo on public.%I for select to authenticated using ((select privado.rol_sistema())=''admin'')',t);
 execute format('create trigger audit_demo after insert or update on public.%I for each row execute function privado.registrar_auditoria()',t);
 end loop;
end $f$;
create trigger respuestas_demo_inmutable before update or delete on public.respuestas_cpe_demo for each row execute function privado.kardex_inmutable();

-- Allocates once, and stores the exact JSON before the external call. No retry of a send after timeout.
create function public.reservar_emision_demo_erp(p_preparacion uuid,p_serie text,p_ruc text) returns jsonb
language plpgsql security definer set search_path='' as $f$
declare d public.preparaciones_cpe; o public.ordenes_trabajo; s public.series_cpe_demo; e public.emisiones_cpe_demo; line record; items jsonb:='[]'::jsonb; payload jsonb; vu numeric; pu numeric; unidad text; n integer;
begin
 if coalesce(privado.rol_sistema(),'')<>'admin' then raise exception 'Operación no autorizada'; end if;
 select * into d from public.preparaciones_cpe where id=p_preparacion for update;
 if not found or d.estado<>'preparado' then raise exception 'Preparación no disponible'; end if;
 if p_ruc is distinct from d.emisor_ruc or p_serie is null or not ((d.tipo='01' and p_serie ~ '^F[A-Z0-9]{3}$') or (d.tipo='03' and p_serie ~ '^B[A-Z0-9]{3}$')) then raise exception 'Emisor o serie demo no coincide'; end if;
 select * into e from public.emisiones_cpe_demo where preparacion_id=d.id;
 if found then return jsonb_build_object('id',e.id,'nueva',false,'payload',e.payload); end if;
 select * into strict o from public.ordenes_trabajo where id=d.orden_id for update;
 if o.cancelada_en is not null then raise exception 'Orden cancelada'; end if;
 if d.forma_pago<>'contado' then raise exception 'Emisión demo limitada a contado'; end if;
 for line in select i.*,q.material from public.preparacion_cpe_items i join public.cotizacion_items q on q.id=i.item_origen_id where i.preparacion_id=d.id order by i.id loop
  -- Conservative supported subset. Never silently convert a commercial discount to a different fiscal treatment.
  if line.descuento<>0 or line.descuento_pct<>0 then raise exception 'Emisión demo: descuento requiere homologación'; end if;
  unidad:=case when not line.material then 'ZZ' when upper(trim(line.unidad)) in ('UND','UN','NIU') then 'NIU' when upper(trim(line.unidad)) in ('L','LTR') then 'LTR' when upper(trim(line.unidad)) in ('KG','KGM') then 'KGM' else null end;
  if unidad is null then raise exception 'Unidad tributaria no mapeada'; end if;
  vu:=round(line.subtotal/line.cantidad,6);
  pu:=round(vu*1.18,6);
  if round(vu*line.cantidad,2)<>line.subtotal or round(pu*line.cantidad,2)<>line.total then raise exception 'Importe unitario no conciliado'; end if;
  items:=items||jsonb_build_array(jsonb_build_object('unidad_de_medida',unidad,'codigo',line.item_origen_id::text,'descripcion',line.nombre,'cantidad',line.cantidad,'valor_unitario',vu,'precio_unitario',pu,'descuento',0,'subtotal',line.subtotal,'tipo_de_igv',1,'igv',line.igv,'total',line.total,'anticipo_regularizacion',false));
 end loop;
 if jsonb_array_length(items)=0 then raise exception 'Sin líneas de emisión'; end if;
 insert into public.series_cpe_demo(emisor_ruc,tipo,serie) values(d.emisor_ruc,d.tipo,p_serie) on conflict(emisor_ruc,tipo,serie) do nothing;
 update public.series_cpe_demo set ultimo=ultimo+1 where emisor_ruc=d.emisor_ruc and tipo=d.tipo and serie=p_serie returning * into strict s;
 n:=s.ultimo;
 payload:=jsonb_build_object('operacion','generar_comprobante','tipo_de_comprobante',case when d.tipo='01' then 1 else 2 end,'serie',s.serie,'numero',n,
 'sunat_transaction',1,'cliente_tipo_de_documento',d.receptor_tipo::integer,'cliente_numero_de_documento',d.receptor_documento,'cliente_denominacion',d.receptor_nombre,
 'cliente_direccion','','fecha_de_emision',to_char(now() at time zone 'America/Lima','DD-MM-YYYY'),'moneda',1,'porcentaje_de_igv',18,'total_gravada',d.subtotal,'total_igv',d.igv,'total',d.total,
 'enviar_automaticamente_a_la_sunat',true,'enviar_automaticamente_al_cliente',false,'codigo_unico',d.id::text,'formato_de_pdf','A4','items',items);
 insert into public.emisiones_cpe_demo(preparacion_id,serie_id,numero,payload,actor_id) values(d.id,s.id,n,payload,auth.uid()) returning * into e;
 return jsonb_build_object('id',e.id,'nueva',true,'payload',e.payload);
end $f$;
-- Only trusted server service role can store provider responses; never browser/user.
create function public.registrar_respuesta_cpe_demo_erp(p_emision uuid,p_operacion text,p_http integer,p_respuesta jsonb) returns text
language plpgsql security definer set search_path='' as $f$
declare e public.emisiones_cpe_demo; s public.series_cpe_demo; accepted boolean;
begin
 if p_operacion not in ('generar_comprobante','consultar_comprobante') or p_http is null or p_http not between 0 and 599 or p_respuesta is null or jsonb_typeof(p_respuesta)<>'object' or length(p_respuesta::text)>65536 then raise exception 'Respuesta inválida'; end if;
 select * into strict e from public.emisiones_cpe_demo where id=p_emision for update;
 select * into strict s from public.series_cpe_demo where id=e.serie_id;
 accepted:=coalesce(p_http between 200 and 299 and p_respuesta->'aceptada_por_sunat'='true'::jsonb and p_respuesta->>'sunat_responsecode'='0'
 and p_respuesta->>'tipo_de_comprobante'=case when s.tipo='01' then '1' else '2' end
 and p_respuesta->>'serie'=s.serie and p_respuesta->>'numero'=e.numero::text,false);
 insert into public.respuestas_cpe_demo(emision_id,operacion,http_status,respuesta,aceptada_demo) values(e.id,p_operacion,p_http,p_respuesta,accepted);
 if accepted and e.estado<>'aceptado_demo' then update public.emisiones_cpe_demo set estado='aceptado_demo' where id=e.id; end if;
 return case when accepted or e.estado='aceptado_demo' then 'aceptado_demo' else 'pendiente_consulta' end;
end $f$;
revoke all on function public.reservar_emision_demo_erp(uuid,text,text),public.registrar_respuesta_cpe_demo_erp(uuid,text,integer,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.reservar_emision_demo_erp(uuid,text,text) to authenticated;
grant execute on function public.registrar_respuesta_cpe_demo_erp(uuid,text,integer,jsonb) to service_role;
commit;
