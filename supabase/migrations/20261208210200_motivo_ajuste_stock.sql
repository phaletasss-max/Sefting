-- Corrección · El ajuste manual de stock exige un motivo.
--
-- ajustar_stock_erp movía el kardex sin decir por qué. Ahora recibe p_motivo (de 5 a 240
-- caracteres sin contar espacios al inicio y al final) y lo guarda en la nota del movimiento.
-- PostgREST resuelve la función por el nombre de sus argumentos: se borra la firma anterior para
-- que no quede una forma de ajustar sin motivo, y la nueva conserva los permisos de la anterior.
-- Firma nueva: (uuid, text, text, numeric, text). No coincide con la función sobrante
-- public.ajustar_stock_erp(uuid, numeric, text) que producción conserva de una rama abandonada;
-- esta migración no la toca.

drop function if exists public.ajustar_stock_erp(uuid, text, text, numeric);

-- public.ajustar_stock_erp: última versión en 20261207100000_permisos_por_accion.sql; agrega el motivo obligatorio.
create function public.ajustar_stock_erp(
  p_id uuid, p_producto text, p_almacen text, p_delta numeric, p_motivo text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  existente public.movimientos_stock_erp;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_movimiento uuid;
begin
  perform privado.exigir_permiso('stock.ajustar');
  if p_id is null then raise exception 'Movimiento de stock inválido' using errcode = '22023'; end if;
  if length(v_motivo) not between 5 and 240 then
    raise exception 'Escribe el motivo del ajuste (de 5 a 240 caracteres)' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ajuste-stock:' || p_id::text, 0));
  select * into existente from public.movimientos_stock_erp where tipo = 'ajuste' and referencia = p_id;
  if found then
    if existente.producto_id = p_producto and existente.almacen = p_almacen
      and existente.variacion = p_delta and existente.registrado_por = auth.uid() then
      return existente.id;
    end if;
    raise exception 'La referencia corresponde a otro ajuste' using errcode = '22023';
  end if;
  v_movimiento := privado.mover_stock_erp(p_producto, p_almacen, p_delta, 'ajuste', p_id);
  update public.movimientos_stock_erp set nota = v_motivo where id = v_movimiento;
  return v_movimiento;
end $$;

revoke all on function public.ajustar_stock_erp(uuid, text, text, numeric, text)
  from public, anon, service_role;
grant execute on function public.ajustar_stock_erp(uuid, text, text, numeric, text) to authenticated;
