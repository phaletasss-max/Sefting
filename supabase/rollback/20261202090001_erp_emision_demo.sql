begin;
do $r$ begin if exists(select 1 from public.emisiones_cpe_demo) then raise exception 'Hay intentos demo: conservar historial'; end if; end $r$;
drop function public.registrar_respuesta_cpe_demo_erp(uuid,text,integer,jsonb),public.reservar_emision_demo_erp(uuid,text,text);
drop table public.respuestas_cpe_demo,public.emisiones_cpe_demo,public.series_cpe_demo;
commit;
