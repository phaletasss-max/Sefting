begin;
do $$ begin
 if exists(select 1 from public.acta_evidencias) or exists(select 1 from public.actas where cerrada_en is not null or correlativo not like 'LEG-ACT-%') then
 raise exception 'Existen actas o evidencias nuevas: conservar y corregir hacia adelante o restaurar backup conciliado'; end if;
 if to_regclass('storage.objects') is not null then
  if exists(select 1 from storage.objects where bucket_id='actas-privadas') then raise exception 'Bucket no vacío'; end if;
  execute 'drop policy if exists sefting_actas_select on storage.objects';
  execute 'drop policy if exists sefting_actas_insert on storage.objects';
  raise notice 'Bucket vacío conservado: eliminar mediante Storage API después de confirmar la reversión SQL';
 end if;
end $$;
drop trigger validar_kardex_orden on public.movimientos_kardex;
drop function privado.validar_kardex_orden(),public.iniciar_orden_erp(uuid),public.cancelar_orden_erp(uuid,text),public.evidencias_orden_erp(uuid);
drop function public.guardar_acta_erp(uuid,jsonb),public.reservar_evidencia_acta(uuid,text,text,integer),public.confirmar_evidencia_acta(text,boolean),public.cerrar_acta_erp(uuid),public.puede_leer_evidencia_acta(text),public.puede_subir_evidencia_acta(text);
drop trigger preparar_acta_erp on public.actas;
drop trigger vincular_acta_orden on public.ordenes_trabajo;
drop trigger proteger_acta_erp on public.actas;
drop function privado.preparar_acta_erp(),privado.vincular_acta_orden(),privado.proteger_acta_erp();
drop table public.acta_evidencias;
drop function privado.mecanico_acta_asignada(uuid);
alter table public.actas drop column orden_id,drop column correlativo,drop column checklist,drop column condicion,drop column firmante,drop column conformidad,drop column cerrada_en,drop column cerrada_por;
alter table public.ordenes_trabajo drop constraint ordenes_trabajo_id_visita_id_key;
commit;
