-- PT-29: auditoría de la solicitud y resolución, control de cambios concurrentes de referencia.
-- No reescribe límites existentes (NULL conserva la configuración histórica).
create trigger auditoria_autorizaciones_descuento after insert or update or delete
  on privado.autorizaciones_descuento_cotizacion
  for each row execute function privado.registrar_auditoria();

create or replace function privado.exigir_descuento_cotizacion() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  h jsonb;
begin
  if old.estado<>'borrador' or new.estado<>'enviada' or old.presupuesto_global then return new; end if;
  perform 1 from public.parametros_erp where unica for share;
  perform 1 from public.perfiles where id=old.vendedor_id for share;
  -- El catálogo no puede cambiar entre la huella y el envío.
  perform 1 from public.productos p where exists(select 1 from public.cotizacion_lineas_erp l where l.cotizacion_id=old.id and l.retirada_en is null and l.producto_id=p.legacy_id)
    order by p.legacy_id collate "C" for share;
  h:=privado.huella_descuento_cotizacion(old.id);
  if h is null then raise exception 'No se pudo verificar el límite de descuento' using errcode='22023'; end if;
  if (h->>'requiere')::boolean and not exists(select 1 from privado.autorizaciones_descuento_cotizacion a
    where a.cotizacion_id=old.id and a.revision=old.revision and a.estado='aprobada' and a.huella=h) then
    raise exception 'El descuento requiere autorización de administración antes de enviar' using errcode='22023';
  end if;
  return new;
end $$;
