-- PT-06.2 · Aprobación del conteo físico.
-- Solo el administrador aprueba un conteo cerrado. Cada diferencia (contado − teórico congelado)
-- genera un movimiento 28 «ajuste por diferencia de inventario» valorizado al promedio vigente,
-- con el número de conteo como documento. Lo vendido o comprado durante el conteo se respeta:
-- se suma solo la diferencia, no se reemplaza el saldo.

create function public.aprobar_conteo_erp(p_id uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_conteo public.conteos_erp;
  v_linea public.conteo_lineas_erp;
  v_ajustes integer := 0;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_conteo from public.conteos_erp where id = p_id for update;
  if not found then
    raise exception 'Conteo no encontrado' using errcode = '22023';
  end if;
  if v_conteo.estado = 'aprobado' then
    return (select count(*)::integer from public.movimientos_stock_erp m
      where m.tipo = 'conteo' and m.referencia = p_id);
  end if;
  if v_conteo.estado <> 'contado' then
    raise exception 'Cierra la captura del conteo antes de aprobarlo' using errcode = '22023';
  end if;
  if not exists (select 1 from privado.almacenes_stock_erp() a where a.id = v_conteo.almacen) then
    raise exception 'El almacén del conteo ya no está activo' using errcode = '22023';
  end if;
  for v_linea in select * from public.conteo_lineas_erp
    where conteo_id = p_id and contado is not null and contado <> teorico
    order by producto_id collate "C"
  loop
    perform privado.registrar_movimiento_stock_erp(v_linea.producto_id, v_conteo.almacen,
      v_linea.contado - v_linea.teorico, 'conteo', p_id, null, null);
    v_ajustes := v_ajustes + 1;
  end loop;
  update public.conteos_erp set estado = 'aprobado', aprobado = now(), aprobado_por = auth.uid()
  where id = p_id;
  return v_ajustes;
end $$;

-- El kardex muestra el conteo que originó cada ajuste (CI-n).
create or replace function privado.documento_movimiento_erp(p_tipo text, p_referencia uuid)
returns table(tipo_doc text, serie text, numero text, etiqueta text)
language plpgsql stable set search_path = '' as $$
declare
  v_compra public.compras_erp;
  v_venta public.ventas_taller;
  v_cpe public.cpe_ventas_erp;
  v_transferencia public.transferencias_erp;
  v_conteo public.conteos_erp;
begin
  if p_tipo = 'compra' then
    select * into v_compra from public.compras_erp c where c.id = p_referencia;
    if found then
      if v_compra.referencia_proveedor ~ '^[A-Z0-9]{4}-[0-9]{1,8}$' then
        tipo_doc := '01';
        serie := split_part(v_compra.referencia_proveedor, '-', 1);
        numero := split_part(v_compra.referencia_proveedor, '-', 2);
      else
        tipo_doc := '00'; serie := 'OC'; numero := v_compra.numero::text;
      end if;
      etiqueta := concat_ws(' · ', 'OC-' || v_compra.numero, v_compra.referencia_proveedor);
      return next; return;
    end if;
  elsif p_tipo in ('venta', 'devolucion') then
    select * into v_venta from public.ventas_taller v where v.id = p_referencia;
    if found then
      select * into v_cpe from public.cpe_ventas_erp c where c.venta_id = p_referencia;
      if found then
        tipo_doc := case v_cpe.tipo when 'factura' then '01' else '03' end;
        serie := v_cpe.serie; numero := v_cpe.numero::text;
        etiqueta := v_cpe.serie || '-' || v_cpe.numero;
      else
        tipo_doc := '00'; serie := 'NV'; numero := v_venta.numero::text;
        etiqueta := 'NV-' || v_venta.numero;
      end if;
      if p_tipo = 'devolucion' then etiqueta := 'Devolución de ' || etiqueta; end if;
      return next; return;
    end if;
  elsif p_tipo in ('transferencia', 'merma') then
    select * into v_transferencia from public.transferencias_erp t where t.id = p_referencia;
    if found then
      tipo_doc := '00'; serie := 'TR'; numero := v_transferencia.numero::text;
      etiqueta := 'TR-' || v_transferencia.numero || ' · ' || v_transferencia.origen || ' → ' || v_transferencia.destino;
      if p_tipo = 'merma' then etiqueta := 'Diferencia de ' || etiqueta; end if;
      return next; return;
    end if;
  elsif p_tipo = 'conteo' then
    select * into v_conteo from public.conteos_erp c where c.id = p_referencia;
    if found then
      tipo_doc := '00'; serie := 'CI'; numero := v_conteo.numero::text;
      etiqueta := 'Conteo CI-' || v_conteo.numero;
      return next; return;
    end if;
  elsif p_tipo = 'saldo_inicial' then
    tipo_doc := '00'; serie := 'SI'; etiqueta := 'Saldo importado';
    return next; return;
  elsif p_tipo = 'ajuste' then
    tipo_doc := '00'; serie := 'AJ'; etiqueta := 'Ajuste manual';
    return next; return;
  end if;
  tipo_doc := '00'; etiqueta := p_tipo;
  return next;
end $$;

revoke all on function public.aprobar_conteo_erp(uuid) from public, anon, authenticated, service_role;
grant execute on function public.aprobar_conteo_erp(uuid) to authenticated;
