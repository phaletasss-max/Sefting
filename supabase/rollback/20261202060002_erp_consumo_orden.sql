begin;
do $r$ begin
 if exists(select 1 from public.consumos_orden) or exists(select 1 from public.reversiones_consumo_orden) or exists(select 1 from public.auditoria where tabla='configuracion_consumo_erp' and actor_id is not null) then raise exception 'Hay operaciones o configuración de consumo: corregir hacia adelante'; end if;
end $r$;
drop trigger consumir_al_iniciar_orden on public.ordenes_trabajo;
drop function privado.consumir_al_iniciar_orden(),privado.movimiento_consumo_orden(uuid,numeric,text,uuid,text),public.configurar_consumo_orden_erp(boolean,uuid),public.revertir_y_cancelar_orden_erp(uuid,text);
drop table public.reversiones_consumo_orden,public.consumos_orden,public.configuracion_consumo_erp;
drop index public.kardex_consumo_orden_unico;
alter table public.movimientos_kardex drop constraint movimientos_kardex_tipo_check;
alter table public.movimientos_kardex add constraint movimientos_kardex_tipo_check check(tipo in ('apertura','ajuste','entrada','salida','transferencia_salida','transferencia_entrada','reversion'));
commit;
