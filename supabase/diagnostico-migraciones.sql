-- Sefting · ¿qué migraciones tiene esta base?
-- Solo lee: no cambia nada. Ejecútalo en Supabase → SQL Editor y copia el resultado.
with fn(esquema, nombre) as (
  select n.nspname, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
),
col(tabla, columna) as (
  select table_schema || '.' || table_name, column_name from information_schema.columns
)
select migracion, aplicada from (values
  ('20261201005118_solicitudes_cita',            to_regclass('public.solicitudes_cita') is not null),
  ('20261201005120_catalogo_empresa',            to_regclass('public.empresa') is not null),
  ('20261202040628_0_sistema_acceso',            to_regclass('public.sedes') is not null),
  ('20261202040630_0_taller',                    to_regclass('public.clientes') is not null),
  ('20261202040631_0_mantenimientos',            to_regclass('public.mantenimientos') is not null),
  ('20261202040632_0_inventario_interno',        case when to_regclass('public.catalogo_publico') is null then null
                                                   else not has_table_privilege('anon', 'public.catalogo_publico', 'select') end),
  ('20261202042148_consulta_existencias',        exists (select 1 from fn where esquema = 'public' and nombre = 'consultar_existencias_sistema')),
  ('20261202042200_facturacion_interna',         to_regclass('public.documentos_servicio') is not null),
  ('20261203000100_resultados_mensuales',        to_regclass('public.resultados_mensuales') is not null),
  ('20261203000200_mantenimiento_desde_vehiculo', exists (select 1 from fn where esquema = 'public' and nombre = 'programar_mantenimiento_vehiculo')),
  ('20261203000300_reutilizar_propietario',      exists (select 1 from fn where esquema = 'privado' and nombre = 'normalizar_documento_cliente')),
  ('20261203000400_ventas_taller',               to_regclass('public.ventas_taller') is not null),
  ('20261203000500_stock_operativo',             to_regclass('public.stock_operativo_saldos') is not null),
  ('20261203000600_compras_erp',                 to_regclass('public.proveedores_erp') is not null),
  ('20261203000700_caja_erp',                    to_regclass('public.caja_turnos') is not null),
  ('20261203000800_ventas_mostrador',            exists (select 1 from col where tabla = 'public.ventas_taller' and columna = 'cliente_mostrador_id')),
  ('20261203001000_caja_pagos_proveedor',        exists (select 1 from fn where esquema = 'privado' and nombre = 'aplicar_pago_proveedor_caja')),
  ('20261203001100_devoluciones_mostrador',      to_regclass('public.devoluciones_mostrador') is not null),
  ('20261203001200_repuestos_taller',            exists (select 1 from pg_constraint where conname = 'ventas_taller_items_origen_repuesto')),
  ('20261203001300_diagnostico_erp',             exists (select 1 from fn where esquema = 'public' and nombre = 'diagnostico_erp')),
  ('20261203001400_cpe_ventas',                  to_regclass('public.series_cpe_erp') is not null),
  ('20261203001500_maestros_productos',          exists (select 1 from fn where esquema = 'public' and nombre = 'listar_productos_erp')),
  ('20261203001600_dashboard_erp',               exists (select 1 from fn where esquema = 'public' and nombre = 'dashboard_erp')),
  ('20261203001700_documentos_venta',            exists (select 1 from fn where esquema = 'public' and nombre = 'documento_venta_erp')),
  ('20261203001800_respuesta_cpe',               exists (select 1 from fn where esquema = 'public' and nombre = 'registrar_respuesta_cpe')),
  ('20261203001900_correccion_registros',        exists (select 1 from fn where esquema = 'public' and nombre = 'actualizar_cliente')),
  ('20261203002000_notas_credito',               to_regclass('public.notas_credito_erp') is not null),
  ('20261203002100_dashboard_anio',              to_regprocedure('public.dashboard_erp(text, integer)') is not null),
  ('20261203002200_actas_revision',              to_regprocedure('public.acta_visita_erp(uuid)') is not null),
  ('20261203002300_entrega_con_saldo',           to_regclass('public.autorizaciones_entrega') is not null),
  ('20261204000100_actas_danos', to_regprocedure('privado.validar_danos_acta(jsonb)') is not null),
  ('20261206000100_cotizaciones_erp', to_regclass('public.cotizaciones_erp') is not null
    and to_regclass('public.cotizacion_lineas_erp') is not null
    and to_regclass('public.resumen_cotizaciones_erp') is not null
    and to_regprocedure('public.crear_borrador_cotizacion_erp(uuid,uuid,uuid,text,integer,text,text,jsonb)') is not null),
  ('20261206000200_cotizaciones_estados',
    to_regprocedure('public.crear_cotizacion(uuid,uuid,uuid,text,integer,text,text,jsonb)') is not null
    and to_regprocedure('public.guardar_borrador(uuid,uuid,integer,integer,text,text,jsonb)') is not null
    and to_regprocedure('public.enviar_cotizacion(uuid)') is not null
    and to_regprocedure('public.aprobar_cotizacion(uuid,text,text)') is not null
    and to_regprocedure('public.rechazar_cotizacion(uuid,text)') is not null
    and to_regprocedure('public.vencer_cotizaciones(uuid)') is not null),
  ('20261206000300_cotizaciones_pantalla',
    to_regprocedure('public.previsualizar_cotizacion_erp(jsonb)') is not null
    and to_regprocedure('public.vendedores_cotizaciones_erp()') is not null
    and exists (select 1 from col where tabla = 'public.resumen_cotizaciones_erp' and columna = 'por_vencer')
    and exists (select 1 from col where tabla = 'public.resumen_cotizaciones_erp' and columna = 'vendedor_id')),
  ('20261206000400_cotizacion_visita',
    exists (select 1 from col where tabla = 'public.visitas' and columna = 'cotizacion_aprobada_id')
    and to_regprocedure('public.aprobar_cotizacion(uuid,text,text)') is not null
    and to_regprocedure('public.avanzar_visita(jsonb)') is not null),
  ('20261207010000_kardex_valorizado',        to_regclass('public.saldos_stock_erp') is not null),
  ('20261207010100_saldo_inicial_stock',      to_regprocedure('public.diagnostico_inventario_erp()') is not null),
  ('20261207010200_costo_lineas_venta',       to_regclass('public.costos_venta_erp') is not null),
  ('20261207010300_kardex_valorizado_consulta', to_regprocedure('public.kardex_valorizado_erp(text,text,date,date)') is not null),
  ('20261207010400_kardex_fecha_anterior',    to_regprocedure('public.recibir_compra_con_fecha_erp(uuid,text,date,date,text)') is not null),
  ('20261207010500_inventario_producto',      to_regprocedure('public.guardar_producto_erp(text,text,text,text,text,text,text,text,text,numeric,numeric,boolean,text,numeric,numeric,text,boolean)') is not null),
  ('20261207010600_stock_critico',            to_regprocedure('public.stock_critico_erp()') is not null),
  ('20261207010700_almacenes',                to_regclass('public.almacenes') is not null),
  ('20261207010800_sin_stock_negativo',       coalesce(position('Stock insuficiente' in pg_get_functiondef(to_regprocedure('privado.registrar_movimiento_stock_erp(text,text,numeric,text,uuid,numeric,uuid)'))) > 0, false)),
  ('20261207010900_costo_por_venta',          to_regclass('public.costo_ventas_erp') is not null),
  ('20261207011000_utilidad_bruta',           to_regprocedure('public.utilidad_bruta_erp(text,integer)') is not null),
  ('20261207011100_inventario_valorizado',    to_regprocedure('public.inventario_valorizado_erp(date)') is not null),
  ('20261207011200_transferencias',           to_regclass('public.transferencias_erp') is not null),
  ('20261207011300_conteo_fisico',            to_regclass('public.conteos_erp') is not null),
  ('20261207011400_aprobar_conteo',           to_regprocedure('public.aprobar_conteo_erp(uuid)') is not null),
  ('20261207020100_ot_numero_ingreso',        to_regprocedure('public.ingresar_visita_ot(jsonb)') is not null),
  ('20261207020200_ot_estados',               to_regprocedure('public.cambiar_estado_ot(uuid,text,text)') is not null),
  ('20261207020300_ot_bahias_mecanicos',      to_regprocedure('public.asignar_mecanicos_ot(uuid,uuid[],uuid)') is not null),
  ('20261207020400_ot_eventos',               to_regprocedure('public.agregar_nota_ot(uuid,text)') is not null),
  ('20261207020500_ot_dias_taller',           to_regprocedure('public.vehiculos_sin_recoger_erp()') is not null),
  ('20261207020600_ot_piezas_retiradas',      to_regprocedure('public.registrar_pieza_retirada(uuid,text,numeric,text,boolean,text)') is not null),
  ('20261207020700_ot_control_calidad',       to_regprocedure('public.registrar_control_calidad(uuid,jsonb,text,boolean)') is not null),
  ('20261207020750_ot_eventos_secuencia',     exists (select 1 from col where tabla = 'public.ot_eventos' and columna = 'secuencia')),
  ('20261207020800_ot_tareas',                to_regprocedure('public.agregar_tarea_ot(uuid,text,text,uuid,integer)') is not null),
  ('20261207020900_ot_tiempos',               to_regprocedure('public.iniciar_tarea_ot(uuid)') is not null),
  ('20261207021000_ot_productividad',         to_regprocedure('public.productividad_taller_erp(date)') is not null),
  ('20261207030100_evidencias_fotos',        to_regprocedure('public.ingresar_visita_evidencia(jsonb)') is not null),
  ('20261207030200_firmas_acta',             to_regclass('public.firmas_acta') is not null),
  ('20261207030300_clientes_contacto',       to_regprocedure('public.actualizar_contacto_cliente(uuid,text,text,text,text,text[])') is not null),
  ('20261207030400_vehiculos_datos_tecnicos', to_regprocedure('public.actualizar_ficha_vehiculo(uuid,jsonb)') is not null),
  ('20261207030500_propietarios_vehiculo',   to_regclass('public.propietarios_vehiculo') is not null),
  ('20261207030600_vehiculos_vencimientos',  to_regprocedure('public.alertas_vehiculos(integer)') is not null),
  ('20261207030700_mantenimiento_al_entregar', to_regprocedure('public.propuesta_mantenimiento(uuid)') is not null),
  ('20261207030800_ingreso_ot_evidencia',
    position('ingresar_visita_ot' in coalesce(pg_get_functiondef(to_regprocedure('public.ingresar_visita_evidencia(jsonb)')), '')) > 0),
  ('20261207030900_avanzar_visita_orden_existente',
    position('o.operador_id = asignado' in coalesce(pg_get_functiondef(to_regprocedure('public.avanzar_visita(jsonb)')), '')) > 0),
  ('20261207040100_regimen_historial',        to_regprocedure('public.cambiar_regimen_tributario(text,date,text,boolean)') is not null),
  ('20261207040200_comprobantes_regimen',     to_regprocedure('public.comprobantes_permitidos_erp()') is not null),
  ('20261207040300_topes_regimen',            to_regprocedure('public.topes_regimen_erp(text)') is not null),
  ('20261207040400_registros_ventas_compras', to_regprocedure('public.registro_ventas_erp(text)') is not null),
  ('20261207040500_obligaciones_regimen',     to_regprocedure('public.obligaciones_empresa_erp(integer)') is not null),
  ('20261207040600_ventas_suspendidas',       to_regprocedure('public.suspender_venta_erp(uuid,uuid,jsonb)') is not null),
  ('20261207040700_aprobacion_compras',       to_regprocedure('public.enviar_compra_aprobacion(uuid)') is not null),
  ('20261207040800_cxp_manual_historial_costos', to_regprocedure('public.registrar_cxp_manual(uuid,uuid,text,text,text,date,date,numeric)') is not null),
  ('20261207050000_configuracion_empresa',    to_regprocedure('public.actualizar_empresa_erp(jsonb)') is not null),
  ('20261207050100_parametros_erp',           to_regprocedure('public.actualizar_parametros_erp(jsonb)') is not null),
  ('20261207050200_catalogos_editables',      to_regprocedure('public.guardar_punto_checklist_erp(uuid,text,text,integer,boolean)') is not null),
  ('20261207050300_ventas_demo_ruc',          to_regclass('public.ventas_demo_ruc_erp') is not null),
  ('20261207050400_exportaciones_erp',        to_regprocedure('public.exportar_kardex_erp(text,text)') is not null),
  ('20261207050500_cancelacion_ot_cotizaciones', to_regprocedure('privado.validar_ot_no_cancelada(uuid)') is not null),
  ('20261207060000_convertir_cotizacion',     to_regprocedure('public.convertir_cotizacion(uuid)') is not null
    and exists (select 1 from col where tabla = 'public.cotizaciones_erp' and columna = 'venta_id')),
  ('20261207070000_arqueo_denominacion',    to_regprocedure('public.cerrar_turno_caja_arqueo(uuid,uuid,jsonb,text)') is not null),
  ('20261207070100_reabrir_turno_caja',     to_regprocedure('public.reabrir_turno_caja(uuid,text)') is not null),
  ('20261207070200_medios_yape_plin',       exists (select 1 from pg_constraint where conname = 'ventas_taller_cobros_operacion_billetera')),
  ('20261207070300_cuentas_bancarias',      to_regprocedure('public.depositar_caja_banco(uuid,uuid,uuid,numeric,text)') is not null),
  ('20261207080000_adelantos',              to_regprocedure('public.registrar_adelanto(uuid,text,uuid,numeric,text,text)') is not null),
  ('20261207080100_estado_cuenta',          to_regprocedure('public.estado_cuenta_cliente(uuid,date,date)') is not null),
  ('20261207080200_cuentas_por_cobrar',     to_regprocedure('public.cuentas_por_cobrar_erp(text,date,text,integer,integer,integer)') is not null),
  ('20261207080300_fusion_clientes',        to_regprocedure('public.fusionar_clientes(uuid,uuid,text)') is not null),
  ('20261207080400_dolares',                to_regprocedure('public.registrar_cobro_moneda(uuid,uuid,text,numeric,text,text)') is not null),
  ('20261207080500_adelantos_yape_plin',    exists (select 1 from pg_constraint where conname = 'adelantos_erp_medio_check' and pg_get_constraintdef(oid) like '%yape%')),
  ('20261207090000_reservas_stock',         to_regprocedure('public.reservas_cotizacion_erp(uuid)') is not null),
  ('20261207090100_consumo_ot',             to_regprocedure('public.consumir_repuesto_ot(uuid,uuid,uuid,text,text,numeric,text)') is not null),
  ('20261207090200_stock_disponible',       to_regprocedure('public.stock_disponible_erp(text[])') is not null),
  ('20261207100000_permisos_por_accion',    to_regprocedure('privado.puede(text)') is not null),
  ('20261207100100_intentos_denegados',     to_regprocedure('public.registrar_acceso_denegado(text)') is not null),
  ('20261207100200_pantalla_permisos',      to_regprocedure('public.guardar_permisos_accion(text,text[],text)') is not null),
  ('20261207100300_rol_almacen',            to_regprocedure('public.compras_por_recibir_erp()') is not null),
  ('20261207100400_lecturas_conteo_idempotentes', to_regclass('privado.lecturas_conteo_erp') is not null
    and to_regprocedure('public.registrar_lectura_conteo_erp(uuid,uuid,text,numeric,boolean)') is not null),
  ('20261207100500_configuracion_ubicaciones', to_regprocedure('public.guardar_sede_erp(uuid,text,boolean)') is not null
    and to_regprocedure('public.guardar_bahia_erp(uuid,text,integer,boolean,boolean)') is not null),
  ('20261207100600_reportes_ventas_gerencia', to_regprocedure('public.reportes_ventas_gerencia(text,text)') is not null),
  ('20261207100700_reportes_cxp', to_regprocedure('public.reporte_cxp_erp(text)') is not null),
  ('20261207100800_reportes_inventario_gerencia', to_regprocedure('public.reportes_inventario_gerencia(text)') is not null),
  ('20261207100900_reportes_ventas_mecanicos', to_regprocedure('public.reportes_ventas_mecanicos(text,text)') is not null),
  ('20261207101000_recepcion_parcial_compras', to_regclass('privado.recepciones_compra_erp') is not null and to_regprocedure('public.recibir_compra_parcial_erp(uuid,uuid,jsonb,text,date)') is not null),
  ('20261207101100_devoluciones_proveedor', to_regclass('public.devoluciones_proveedor_erp') is not null and to_regprocedure('public.devolver_compra_erp(uuid,uuid,jsonb,text,text)') is not null),
  ('20261207101200_conciliacion_cxp_dashboard', coalesce((select strpos(p.prosrc,'cxp_saldo_favor')>0 from pg_proc p where p.oid=to_regprocedure('public.dashboard_erp(text,integer)')),false))
) as m(migracion, aplicada)
order by migracion;
