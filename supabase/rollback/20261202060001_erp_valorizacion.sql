begin;
-- Once any movement was valued, preserve the valuation trail.
do $rb$ begin
 if exists(select 1 from public.valor_existencias where ultimo_movimiento is not null) or exists(select 1 from public.conciliaciones_valor_stock) then raise exception 'Hay movimientos valorizados: corregir hacia adelante'; end if;
end $rb$;
drop function public.conciliar_valor_stock_erp(uuid,numeric,text),public.consultar_alertas_stock_erp(integer);
drop table public.conciliaciones_valor_stock;
drop function public.consultar_valorizacion_erp(text,integer),public.registrar_documento_stock(uuid,text,uuid,uuid,numeric,text,numeric);
alter function privado.registrar_documento_stock(uuid,text,uuid,uuid,numeric,text) set schema public;
grant execute on function public.registrar_documento_stock(uuid,text,uuid,uuid,numeric,text) to authenticated;
drop trigger costo_documento_stock on public.documentos_stock;
drop function privado.costo_documento_stock();
drop trigger valorar_movimiento_stock on public.movimientos_kardex;
drop function privado.valorar_movimiento_stock();
drop table public.valor_existencias;
alter table public.movimientos_kardex drop column costo_unitario_stock,drop column valor_movimiento,drop column valor_antes,drop column valor_despues;
alter table public.documentos_stock drop column costo_entrada;
commit;
