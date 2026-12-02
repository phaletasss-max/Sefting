begin;
do $r$ begin
 if exists(select 1 from public.emisiones_cpe_demo) or exists(select 1 from public.archivos_cpe_demo) then raise exception 'Hay emisiones demo: conservar historial'; end if;
 if to_regclass('storage.objects') is not null and exists(select 1 from storage.objects where bucket_id='cpe-demo-privado') then raise exception 'Bucket demo no vacío'; end if;
 if to_regclass('storage.objects') is not null then execute 'drop policy if exists sefting_cpe_demo_select on storage.objects'; end if;
end $r$;
drop trigger bloquear_descarte_cpe_demo on public.preparaciones_cpe;
drop trigger proteger_emision_cpe_demo on public.emisiones_cpe_demo;
drop function privado.bloquear_descarte_cpe_demo(),privado.proteger_emision_cpe_demo(),public.registrar_archivo_cpe_demo_erp(uuid,text,text,integer),public.puede_leer_archivo_cpe_demo(text);
drop table public.archivos_cpe_demo;
-- Empty bucket removal through Storage API only, after rollback.
commit;
