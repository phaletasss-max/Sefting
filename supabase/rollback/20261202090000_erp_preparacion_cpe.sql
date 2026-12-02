begin;
do $r$ begin if exists(select 1 from public.preparaciones_cpe) then raise exception 'Hay preparaciones de CPE: conservar historial y corregir hacia adelante'; end if; end $r$;
drop function public.preparar_cpe_erp(uuid,uuid,text,text,text,text,text,numeric,date),public.descartar_preparacion_cpe_erp(uuid,text);
drop table public.preparacion_cpe_descartes,public.preparacion_cpe_items,public.preparaciones_cpe;
drop function privado.proteger_preparacion_cpe(),privado.ruc_formato_valido(text);
commit;
