# PT-08 · Compras completas

| | |
|---|---|
| Estado | 🟨 adelanto web |
| Prioridad | Fase 1 · Núcleo: cotización, caja, bancos, ventas, compras y régimen |
| Zona | Zona 1 · Almacén |
| Partes | 4 |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

Módulos: inventario, kardex, compras y proveedores. Estándar: [ESTANDAR_ERP.md § 3 y § 4](../ESTANDAR_ERP.md#3-estándar-de-inventario).

Código actual de la zona:

- Base: `supabase/migrations/20261203000500_stock_operativo.sql` (`movimientos_stock_erp`, `stock_operativo_saldos`, `privado.mover_stock_erp`, `kardex_stock_erp`, `ajustar_stock_erp`), `20261203000600_compras_erp.sql`, `20261201005120_catalogo_empresa.sql` (`productos`, `existencias`), `20261203001500_maestros_productos.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/inventario/` (stock y `kardex/`), `compras/`, `cxp/`, `productos/`.
- Tests: `scripts/stock-operativo.test.ts`, `scripts/compras-erp.test.ts`, `scripts/maestros-productos.test.ts`.

Hoy el stock es el saldo importado (`existencias.fisico`) más `stock_operativo_saldos.ajuste_neto`, y los movimientos no guardan costo.

## Partes

### PT-08.1 ✅ Orden de compra con aprobación

- **Base:** estados borrador → por aprobar → aprobada → recibida; sobre un monto configurable, solo admin aprueba.
- **Test:** `compras-erp`: un vendedor no aprueba una orden sobre el tope.
- **Depende de:** —
- **Hecho cuando:** una orden grande queda «por aprobar» hasta que el admin la aprueba.

- **Hecho:** migración `20261207040700_aprobacion_compras.sql` (estado de aprobación en `compras_erp`, tope con historial en `tope_aprobacion_compras`, `enviar_compra_aprobacion`, `aprobar_compra_erp`, `devolver_compra_borrador`, `guardar_tope_aprobacion_compra`; la recepción y los cambios de líneas se bloquean con disparadores fuera de su estado). Interfaz en `compras/` (tope en el listado, sección «Aprobación» en la orden). Test: `scripts/compras-aprobacion.test.ts` (va aparte de `compras-erp`, que solo aplica las migraciones hasta caja). Se quitó la evaluación auxiliar del tope. Las compras siguen siendo solo de administración: el tope distingue la aprobación automática de la manual del admin, sin ampliar el rol vendedor.

### PT-08.2 🟨 Recepción parcial

- **Base:** recibir parte de las líneas; la orden queda «recibida parcialmente» con el pendiente.
- **Depende de:** PT-08.1, PT-01.3
- **Hecho cuando:** dos recepciones parciales completan la orden y el stock suma bien.
- **Candidato backend:** recepciones y líneas privadas, RPC idempotente por solicitud, cantidades pendientes, movimientos de compra al costo aprobado y protección contra anulación, retorno a borrador, recepción completa antigua y fecha anterior. CxP y documento de compra siguen reconocidos al cierre completo; falta confirmar política de facturas/obligaciones parciales y validar la UI de administración y almacén. Formularios de recepción parcial integrados, estados visibles en el listado y bloqueo de recepción antigua cuando ya hay entregas. Pendiente CI y recorrido autenticado.

### PT-08.3 🟨 Devolución a proveedor

- **Base:** devolución desde una compra recibida: sale del stock (06) al costo de entrada y reduce la CxP o genera saldo a favor.
- **Depende de:** PT-01.3
- **Hecho cuando:** la devolución baja el stock y la deuda con el proveedor.
- **Candidato backend:** devolución idempotente por línea de orden completamente recibida, máximo recibido menos devoluciones, stock libre de reservas, código 06, crédito al costo original acumulado y saldo a favor sin modificar pagos. El kardex mantiene promedio ponderado y expone la diferencia frente al crédito (criterio provisional que requiere aprobación contable; no cumple aún el costo de salida original de la PT). Interfaz candidata de administración integrada con cantidades máximas, historial y crédito/saldo a favor. Pendiente CI, recorrido autenticado, dashboard/CxP y registro fiscal, tratamiento de devoluciones de recepciones parciales y aplicación de créditos a otras compras.

### PT-08.4 ✅ CxP manual e historial de precios

- **Base:** registrar cuentas por pagar sin compra (servicios, alquiler), con vencimiento; consulta del último costo por proveedor y producto.
- **Interfaz:** en `cxp/` y en la ficha del producto.
- **Depende de:** —
- **Hecho cuando:** la CxP manual aparece en el listado con su vencimiento.
- **Hecho:** migración `20261207040800_cxp_manual_historial_costos.sql` (`cxp_manual_erp`, `pagos_cxp_manual_erp`, vista `resumen_cxp_manual_erp`, `registrar_cxp_manual`, `pagar_cxp_manual`, `anular_cxp_manual`, `historial_costos_erp`). Interfaz: sección «Cuentas sin compra» en `cxp/` y «Último costo por proveedor» en la ficha del producto (admin). Test: `scripts/cxp-manual.test.ts`. Pendiente fuera de esta parte: los totales de CxP del dashboard aún cuentan solo las compras.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-08-compras-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).

### Conciliación de CxP y dashboard

Candidato: los reportes y el dashboard separan saldo de compras, manuales y saldo a favor sin compensación automática. Excel/PDF conservan importe original, pagos y créditos; el filtro pendiente incluye saldos a favor. No se reescribe el registro histórico de compras ni se presume emisión fiscal. Pendiente CI, validación contable y revisión autenticada.

### Recepción parcial: aceptación técnica

CI 47917278092 (02ff2d4) aprobó la prueba de dos recepciones, idempotencia, stock y CxP al cierre. PT-08.2 cuenta como implementación técnica validada; permanece abierta para recorrido autenticado y política de obligaciones por entrega. Refuerzo posterior: historial visible, consulta única de almacén con pendientes, preservación del formulario y nueva prueba de almacenero. Pendiente CI del refuerzo.

### Devolución durante recepción parcial (candidata 2026-12-10)

Admin puede registrar devolución limitada a unidades brutas recibidas menos las ya devueltas y stock libre. RPC explícito con confirmación de crédito sin reposición; RPC anterior sigue exigiendo recepción completa. Crédito al costo original acumulado, salida a promedio ponderado, CxP solo al cierre con descuento del crédito. No reabre unidades pendientes ni permite reposición, factura parcial o compensación entre órdenes. UI desactivada por defecto (`SEFTING_DEVOLUCION_RECEPCION_PARCIAL=1` tras aceptación); RPC conserva control admin y confirmación. Pendiente CI, aceptación contable de valorización y política de crédito al cierre, y recorrido autenticado. No cierre oficial.

### Conciliación por proveedor (candidata 2026-12-10)

Consulta admin agrupada por UUID real de proveedor, no por nombre. Identifica compras recibidas con saldos a favor y deudas del mismo proveedor; límite teórico `min(deuda,credito)` por proveedor, sin aplicar compensaciones. Totales completos y detalle limitado explícitamente a 100 proveedores/50 órdenes por grupo. No incluye CxP manual ni recepciones sin cerrar. Panel CxP con enlaces a órdenes y validación de consistencia; pruebas de aislamiento por proveedor y roles. Pendiente CI; la aplicación efectiva de créditos exige política contable, autorización y trazabilidad. No aumenta recuento de partes.
