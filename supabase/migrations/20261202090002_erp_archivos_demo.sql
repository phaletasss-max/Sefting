-- Files of the sandbox only. Metadata immutable; private storage with read-only admin policy.
begin;
create table public.archivos_cpe_demo(
 id uuid primary key default gen_random_uuid(),emision_id uuid not null references public.emisiones_cpe_demo(id),
 clase text not null check(clase in ('pdf','xml','cdr')),objeto text not null unique,sha256 text not null check(sha256 ~ '^[a-f0-9]{64}$'),
 bytes integer not null check(bytes between 1 and 8388608),mime text not null,fecha timestamptz not null default now(),
 unique(emision_id,clase),
 check((clase='pdf' and mime='application/pdf') or (clase='xml' and mime='application/xml') or (clase='cdr' and mime='application/zip'))
);
alter table public.archivos_cpe_demo enable row level security;
revoke all on public.archivos_cpe_demo from public,anon,authenticated,service_role;
grant select on public.archivos_cpe_demo to authenticated;
create policy archivos_demo_admin on public.archivos_cpe_demo for select to authenticated using ((select privado.rol_sistema())='admin');
create trigger archivo_demo_inmutable before update or delete on public.archivos_cpe_demo for each row execute function privado.kardex_inmutable();
create trigger audit_archivo_demo after insert on public.archivos_cpe_demo for each row execute function privado.registrar_auditoria();

create function public.puede_leer_archivo_cpe_demo(p_objeto text) returns boolean
language sql stable security definer set search_path='' as $f$
 select coalesce(privado.rol_sistema(),'')='admin' and exists(select 1 from public.archivos_cpe_demo where objeto=p_objeto)
$f$;
revoke all on function public.puede_leer_archivo_cpe_demo(text) from public,anon,authenticated,service_role;
grant execute on function public.puede_leer_archivo_cpe_demo(text) to authenticated;
do $f$ begin
 if to_regclass('storage.buckets') is not null and to_regclass('storage.objects') is not null then
  insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
  values('cpe-demo-privado','cpe-demo-privado',false,8388608,array['application/pdf','application/xml','application/zip'])
  on conflict(id) do update set public=false,file_size_limit=8388608,allowed_mime_types=excluded.allowed_mime_types;
  execute 'create policy sefting_cpe_demo_select on storage.objects for select to authenticated using (bucket_id=''cpe-demo-privado'' and public.puede_leer_archivo_cpe_demo(name))';
 end if;
end $f$;
create function public.registrar_archivo_cpe_demo_erp(p_emision uuid,p_clase text,p_sha256 text,p_bytes integer) returns uuid
language plpgsql security definer set search_path='' as $f$
declare e public.emisiones_cpe_demo; a public.archivos_cpe_demo; obj text; m text; ext text; rid uuid;
begin
 if p_clase is null or p_clase not in ('pdf','xml','cdr') or p_sha256 is null or p_sha256 !~ '^[a-f0-9]{64}$' or p_bytes is null or p_bytes not between 1 and 8388608 then raise exception 'Archivo inválido'; end if;
 select * into e from public.emisiones_cpe_demo where id=p_emision for update;
 if not found or e.estado<>'aceptado_demo' then raise exception 'Emisión demo no aceptada'; end if;
 m:=case p_clase when 'pdf' then 'application/pdf' when 'xml' then 'application/xml' else 'application/zip' end;
 ext:=case when p_clase='cdr' then 'zip' else p_clase end;
 obj:=e.id::text||'/'||p_clase||'-'||p_sha256||'.'||ext;
 select * into a from public.archivos_cpe_demo where emision_id=e.id and clase=p_clase;
 if found then
  if a.sha256<>p_sha256 or a.bytes<>p_bytes then raise exception 'Archivo ya registrado con contenido distinto'; end if;
  return a.id;
 end if;
 if not exists(select 1 from storage.objects o where o.bucket_id='cpe-demo-privado' and o.name=obj and o.metadata->>'size'=p_bytes::text and o.metadata->>'mimetype'=m) then raise exception 'Objeto privado no confirmado'; end if;
 insert into public.archivos_cpe_demo(emision_id,clase,objeto,sha256,bytes,mime) values(e.id,p_clase,obj,p_sha256,p_bytes,m) returning id into rid;
 return rid;
end $f$;
revoke all on function public.registrar_archivo_cpe_demo_erp(uuid,text,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.registrar_archivo_cpe_demo_erp(uuid,text,text,integer) to service_role;

-- A prepared snapshot cannot be discarded after an emission has been reserved.
create function privado.bloquear_descarte_cpe_demo() returns trigger language plpgsql set search_path='' as $f$
begin
 if new.estado='descartado' and exists(select 1 from public.emisiones_cpe_demo where preparacion_id=old.id) then raise exception 'Hay emisión reservada: consultar, no descartar'; end if;
 return new;
end $f$;
create trigger bloquear_descarte_cpe_demo before update of estado on public.preparaciones_cpe for each row execute function privado.bloquear_descarte_cpe_demo();
create function privado.proteger_emision_cpe_demo() returns trigger language plpgsql set search_path='' as $f$
begin
 if tg_op='DELETE' then raise exception 'Emisión demo inmutable'; end if;
 if old.estado='pendiente_consulta' and new.estado='aceptado_demo' and (to_jsonb(old)-'estado')=(to_jsonb(new)-'estado') then return new; end if;
 raise exception 'Emisión demo inmutable';
end $f$;
create trigger proteger_emision_cpe_demo before update or delete on public.emisiones_cpe_demo for each row execute function privado.proteger_emision_cpe_demo();
commit;
