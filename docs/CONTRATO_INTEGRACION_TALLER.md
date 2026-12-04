# Contrato de integración pendiente — circuito de taller

Diseño para implementar SQL después del cierre de código, no SQL ejecutable ni certificación operativa. Base: las 31 migraciones del repositorio; verificar diagnóstico de producción antes de crear o aplicar paquetes. No editar migraciones históricas. El cliente aprobó el flujo y los formatos compactos.

## Orden de implementación

| Bloque | PT | Datos y operaciones requeridas |
|---|---|---|
| 1 | 03.1/2 | Cabecera y líneas de cotización; cliente/vehículo/visita; referencia de catálogo; versión, moneda, tasa y afectación; correlativo; guardar, emitir, revisar, aprobar o rechazar con fecha y evidencia. |
| 2 | 21.1/2, 20, 03.4 | Diagnóstico preliminar y número de servicio/OT; aprobación previa al ingreso para nuevos registros; recepción con km, combustible, llaves y observaciones; alternativa retiro sin trabajo. Preservar casos históricos. |
| 3 | 21.3/4, 23, 04 | Asignación de mecánicos, ejecución y calidad por línea autorizada, cantidad realizada/entregada, pendiente, motivo; reservar/consumir stock según política. |
| 4 | 03.5/6, 09, 28 | Conversión transaccional de las líneas efectivamente ejecutadas; conservar descripción, unidad, cantidad, precio y afectación; aplicación idempotente de adelantos; comprobante según flujo fiscal vigente. |
| 5 | 20, 16, 17 | Actas, conformidad, recomendaciones y firmas; snapshot de datos al registrar, referencias a versión de cotización, OT, venta y CPE, archivo privado y hash; firma en papel sigue válida. |
| 6 | 10, 28, 08, 01-07 | Caja, depósitos, conciliación, cuentas por cobrar/pagar, kardex y costos. Ver requisitos por PT y SQL_PENDIENTES.md. |

## Invariantes

- Un identificador inmutable por registro; correlativos asignados bajo bloqueo, no desde navegador. No convertir un UUID en correlativo.
- Cotización aprobada inmutable: revisión posterior requiere versión nueva; cada línea ejecutada apunta a la versión autorizada. Diferimiento registrado con motivo. Nunca copiar automáticamente una cotización completa a la venta.
- Una operación de conversión idempotente; si falla stock, caja o validación, se revierte la transacción completa. No duplicar movimientos al reintentar.
- El acta de conformidad usa exactamente cantidad, unidad y descripción de la venta, sin precios. No afirmar atención al 100 % sin comparar todas las líneas autorizadas con las ejecutadas y sus cantidades. Si hay devoluciones o correcciones, generar una versión trazable, nunca reescribir el original.
- PDF disponible desde registro, generado a partir de snapshot y versión de plantilla. Persistir evento de generación y hash; si falla la generación, estado pendiente/reintento sin duplicar registro. No almacenar documentos personales en repositorio. CPE y XML fiscales conservan sus reglas y estados; un PDF interno no acredita aceptación fiscal.
- RPC security definer con search_path vacío, autorización por rol, RLS de lectura, auditoría, límites y validación de importes en BD. Mecánico sin costos ni precios. Mantener control de entrega con saldo resuelto.
- Configuración fiscal y crédito: decisiones de contador y negocio; no inventar tasas, vencimientos ni autorización de crédito.

## Pruebas de aceptación requeridas antes de producción

1. Cliente existente y vehículo: diagnóstico, cotización de tres líneas, aprobación, ingreso, orden. Verificar que no se repiten datos.
2. Ejecutar dos líneas y diferir una. Convertir; PDF, comprobante y conformidad coinciden en dos líneas. El tercero queda pendiente, sin consumo ni cobro.
3. Reintentar conversión, cobro y generación de PDF; sin duplicados. Verificar bloqueo concurrente.
4. Stock insuficiente y usuario sin permiso: operación bloqueada; rollback sin movimientos parciales.
5. Recepción con daños, llaves y combustible; salida con observaciones; firmas no presuponen conformidad. Documento firmado permanece inmutable tras cambios de cliente o empresa.
6. Venta anulada/devuelta, nota de crédito, saldo pendiente: no generar nueva conformidad contradictoria; conservar historial y reglas de entrega.
7. Migración histórica: no inferir líneas ni aprobaciones anteriores al ingreso. Diagnóstico previo y posterior; paquete aplicado una vez y segunda ejecución rechazada.
8. Pruebas PGlite, typecheck, lint, build y recorrido autenticado en entorno de prueba. Solo después, responsable aplica SQL y promueve código a producción.

## Estado

La documentación es una especificación de integración, no una migración lista. El índice PT conserva el estado en curso hasta pasar todas sus condiciones. No aplicar SQL desde este archivo.

## Prioridad esencial del negocio

Vehículos/taller, productos/servicios y facturación electrónica primero; ventas derivadas de líneas autorizadas y ejecutadas. El editor vinculado conserva el identificador de catálogo (productos.legacy_id, texto, no UUID) y tipo; un futuro RPC debe verificar existencia, activo, unidad y precio autorizado, no confiar en el navegador. El estado fiscal visible se obtiene de cpe_ventas_erp por venta_id, sin emitir automáticamente ni duplicar comprobantes. La homologación y almacenamiento privado XML/CDR siguen pendientes PT-14. No se crea SQL en este bloque.
