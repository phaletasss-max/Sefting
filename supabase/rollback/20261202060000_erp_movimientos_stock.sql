-- Only before phase 2 business activity. Never erase an operational movement.
begin;
do $r$ begin
 if exists(select 1 from public.documentos_stock) then raise exception 'Hay operaciones de fase 2: corregir hacia adelante'; end if;
end $r$;
drop function public.consultar_kardex_erp(uuid,uuid,integer),public.guardar_almacen_erp(uuid,text,boolean),public.revertir_documento_stock(uuid,uuid,text),public.registrar_documento_stock(uuid,text,uuid,uuid,numeric,text),privado.aplicar_movimiento_stock(uuid,numeric,text,uuid,text);
alter table public.movimientos_kardex drop column documento_stock_id;
drop table public.documentos_stock;
alter table public.movimientos_kardex drop constraint movimientos_kardex_tipo_check;
alter table public.movimientos_kardex add constraint movimientos_kardex_tipo_check check(tipo in ('apertura','ajuste'));
commit;
