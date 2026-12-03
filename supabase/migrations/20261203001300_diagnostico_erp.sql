create function public.diagnostico_erp() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'clientes', to_regclass('public.clientes') is not null and exists (
      select 1 from pg_catalog.pg_attribute where attrelid = to_regclass('public.clientes')
        and attname = 'documento_normalizado' and not attisdropped
    ),
    'taller', to_regprocedure('public.ingresar_visita(jsonb)') is not null
      and to_regprocedure('public.avanzar_visita(jsonb)') is not null,
    'mantenimiento', to_regprocedure('public.programar_mantenimiento_vehiculo(uuid,uuid,text,integer,date)') is not null,
    'ventas', to_regclass('public.resumen_ventas_taller') is not null
      and to_regprocedure('public.crear_venta_taller(uuid,jsonb)') is not null
      and to_regprocedure('public.registrar_cobro_taller(uuid,uuid,numeric,text,text)') is not null,
    'inventario', to_regclass('public.movimientos_stock_erp') is not null
      and to_regprocedure('public.kardex_stock_erp(text,text,integer)') is not null,
    'repuestos_taller', exists (
      select 1 from pg_catalog.pg_constraint
      where conrelid = to_regclass('public.ventas_taller_items')
        and conname = 'ventas_taller_items_origen_repuesto'
    ),
    'mostrador', to_regprocedure('public.crear_venta_mostrador(uuid,uuid,jsonb)') is not null,
    'devoluciones', to_regprocedure('public.devolver_venta_mostrador(uuid,text,jsonb)') is not null,
    'compras', to_regprocedure('public.recibir_compra_erp(uuid,text,date)') is not null
      and to_regprocedure('public.pagar_compra_erp(uuid,uuid,numeric,text,text)') is not null,
    'caja', to_regclass('public.resumen_turnos_caja') is not null
      and to_regprocedure('public.cerrar_turno_caja(uuid,numeric)') is not null
      and exists (
        select 1 from pg_catalog.pg_attribute where attrelid = to_regclass('public.pagos_proveedor_erp')
          and attname = 'movimiento_caja_id' and not attisdropped
      ),
    'reportes', to_regclass('public.resultados_mensuales') is not null
      and to_regprocedure('public.indicadores_ventas_taller()') is not null,
    'documentos_internos', to_regclass('public.documentos_servicio') is not null
      and to_regprocedure('public.registrar_documento_servicio(uuid,uuid,text,text,text,text,numeric,numeric)') is not null
  );
end $$;

revoke all on function public.diagnostico_erp() from public, anon, authenticated, service_role;
grant execute on function public.diagnostico_erp() to authenticated;
