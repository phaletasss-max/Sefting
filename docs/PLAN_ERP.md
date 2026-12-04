# Plan del ERP Sefting · avance y fases pendientes

Fecha: 2026-12-04 · Rama base: `feat/sistema-fase-2` · Referencia del sistema anterior: [REFERENCIA_SISTEMA_ANTERIOR.md](REFERENCIA_SISTEMA_ANTERIOR.md) · Qué es el 100 % y paquetes de trabajo: [ESTANDAR_ERP.md](ESTANDAR_ERP.md)

## Decisiones tomadas

| Tema | Decisión |
|---|---|
| Ramas `codex/erp-integracion` (Sefting-ERP) y `codex/s2-aislamiento-preview` (Sefting-S2) | Se sigue sobre `feat/sistema-fase-2` (la que está en producción) y se porta lo útil. Los worktrees se retiraron. Sus cambios sin commitear quedaron en las ramas **locales** `respaldo/erp-integracion-wip` y `respaldo/s2-aislamiento-wip`. No se subieron a GitHub porque el repositorio es público. Los datos privados de `legacy-data/` se copiaron a `legacy-data/desde-sefting-erp/` (ignorada por git). |
| Sefting Demo / Sefting RUC | Una sola base. **Demo** = todas las ventas vigentes (internas y fiscales). **RUC** = solo ventas con comprobante **aceptado por SUNAT** en ambiente de producción. Se elige con el selector del dashboard. |
| Emisión SUNAT | Mediante proveedor **PSE/OSE por API**. Se deja un adaptador genérico con modo prueba y una guía para registrar URL y token. |

## Avance estimado por módulo (auditado el 2026-12-04)

**Criterio:** el porcentaje mide cuánto de lo que exige [ESTANDAR_ERP.md](ESTANDAR_ERP.md) para ese módulo ya funciona de verdad: guarda en la base, valida en funciones SQL y tiene prueba. **No suman** las pantallas de simulación («laboratorio», «borrador local», «de prueba») ni lo que solo existe en el navegador, aunque se vean completas: cuentan cuando su parte del PT tenga migración y test. Tampoco mide la puesta en producción (ver «Base de producción»).

La tabla anterior (avance global ~68 %) se había medido antes de fijar el estándar y contaba como hecho lo que se veía en pantalla; por eso esta auditoría baja casi todos los módulos.

| Módulo | Avance | Qué funciona y guarda | Qué falta para el 100 % |
|---|---:|---|---|
| Dashboard / vista general | 85 % | Ventas y compras por año, últimos 12 meses, diferencias mensuales, comparación con el año anterior, caja del día, enviados a SUNAT, más vendidos, CxP, régimen, selector Demo/RUC y de año, Excel, accesos por rol | Utilidad bruta (PT-07), alertas de stock mínimo (PT-02), seguimiento de cotizaciones (PT-03.7), tope del régimen (PT-32.3) |
| Vehículos y taller | 60 % | Visitas; actas de ingreso y salida con revisión de 13 puntos, combustible, llaves, objetos, firmante y conformidad, imprimibles; daños por zona (migración 31, sin aplicar en producción); bloqueo de entrega con saldo; OT simple con responsable y garantía; días en taller y seguimiento | OT con número y estados completos, bahía y fecha prometida (PT-21); repuestos de la OT que descuentan stock (PT-04); fotos y firma guardadas en Storage (PT-16, hoy simulación); control de calidad y piezas retiradas (PT-23); tareas y cronómetro (PT-22); ficha completa del vehículo (PT-27) |
| Mantenimientos | 60 % | Programación desde la ficha y resolución | Recordatorios por WhatsApp o correo (PT-17), historial importado |
| Productos y servicios | 55 % | Alta, edición, activo/inactivo, SKU y código de barras únicos, auditoría, exportación a Excel | Imágenes, unidad SUNAT, stock mínimo y máximo, ubicación, precios por mayor, stock inicial al crear (PT-02, PT-11.4) |
| Cotizaciones | 25 % | Una cotización por visita (texto y monto), PDF, corrección, rechazo con retiro y conversión a venta tras aprobar | Todo PT-03 en la base: líneas del catálogo, numeración, vigencia, estados, versiones, cotización de mostrador, conversión con las mismas líneas. El editor de líneas y el flujo de versiones son simulación |
| Ventas | 60 % | Venta de taller y de mostrador, cobros (efectivo, tarjeta, transferencia, billetera), anulación y devolución total, comprobante electrónico | Ventas suspendidas en la base (hoy solo en la pestaña), devolución y NC parciales (PT-09, PT-14), costo de venta (PT-07), adelantos y dólares (PT-28, hoy simulación), Yape y Plin separados (PT-10.4) |
| Compras | 60 % | Proveedores, órdenes, corrección y anulación antes de recibir, recepción, pagos, CxP, PDF de la orden | Aprobación sobre tope (hoy evaluación auxiliar), recepción parcial, devolución a proveedor, CxP manual, costo que actualiza el kardex (PT-08, PT-01) |
| Caja | 60 % | Turnos, movimientos, egresos, pagos a proveedores, efectivo esperado, historial y PDF del cierre | Arqueo por denominación guardado, reapertura con aprobación, Yape y Plin separados, cuentas bancarias y depósitos (PT-10: hoy simulación) |
| Inventario y kardex | 30 % | Stock por almacén, kardex en cantidades, ajustes, movimientos por venta, compra y devolución | Kardex valorizado con costo promedio (PT-01), mínimos y alertas (PT-02), reservas y consumo de taller (PT-04), transferencias (PT-05), conteo físico (PT-06), formatos 12.1 y 13.1 (PT-07) |
| Clientes | 60 % | Directorio, alta desde el vehículo, edición sin duplicar DNI/RUC, activo/inactivo, historial, estado de cuenta y CxC por antigüedad (consulta de ventas existentes, con PDF y Excel) | Fusión de duplicados (PT-15.1), saldo con adelantos (PT-28), datos y etiquetas del cliente (PT-27) |
| Documentos PDF | 65 % | Nota de venta, boleta y factura en A4 y ticket de 80 mm; actas compacta y detallada; cotización; OT; orden de compra; cierre de caja; estado de cuenta | Numeración correlativa de actas, OT y cotizaciones (hoy un código interno largo); hash y QR del comprobante; cotización con líneas; fotos y firmas en las actas |
| Facturación electrónica (SUNAT) | 50 % | Adaptador PSE/OSE con modo simulado; boleta, factura y nota de crédito total con serie propia; envío y consulta solo desde el servidor; anular una venta aceptada exige NC aceptada | **Ningún comprobante real emitido:** falta contratar y homologar el proveedor. NC parcial, comunicación de baja, XML y CDR en Storage (PT-14); comprobantes según el régimen (PT-32.2) |
| Vista Demo / RUC | 35 % | Dashboard y su Excel | Filtro en ventas, compras, inventario, kardex, cotizaciones y reportes (PT-13) |
| Configuración | 15 % | Régimen tributario | Empresa, logo, sedes, almacenes, series, costeo y vigencia de cotizaciones desde la interfaz (PT-11) |
| Permisos | 50 % | 4 roles, 2FA de administración, auditoría | Permisos por acción y aprobaciones (PT-12), rol de almacén (PT-31) |
| Crédito y cobranza | 0 % | — | Solo si el negocio lo confirma (PT-19) |

**Avance global estimado: ~50 %** (promedio ponderado por el uso diario: ventas, catálogo, taller, PDF y SUNAT pesan el doble). Sin contar crédito y cobranza: ~53 %. De las 108 partes de los PT, **2 están ✅** (PT-20) y 26 están 🟨 con interfaz pero sin su SQL.

## Actas: ampliación PT-16.2 (2026-12-04)

En rama de desarrollo: inspección gráfica de 11 zonas, tipo y nota por daño; historial independiente de ingreso/salida, PDF con mapa, descarga y plantillas manuales. Las 26 pruebas, typecheck, lint y build pasaron. Se generó y probó `supabase/aplicar-produccion-actas-danos.sql`. No se incrementa el porcentaje del taller ni se declara terminado el PT hasta revisar visualmente el formulario/PDF; faltan fotos, firmas táctiles y la puesta en producción. No ejecutar la publicación antes de aplicar el SQL.

**Desarrollo web primero:** vistas laterales sincronizadas con el mapa superior y con los PDF. Las migraciones se mantienen sin aplicar; inventario y orden de aplicación en [SQL_PENDIENTES.md](SQL_PENDIENTES.md).

Laboratorio web de evidencia: captura local de fotos, comparación ingreso/salida y lienzos de firma de práctica. No guarda datos ni modifica Supabase. La finalización operativa depende de Storage y las validaciones pendientes.

Administración de actas: búsqueda por placa/cliente, filtros de tipo, fecha y conformidad, paginación, perfiles de columnas y acceso a PDF. Matriz de aceptación: [ACTAS_PRUEBA_ADMIN.md](ACTAS_PRUEBA_ADMIN.md). Sin SQL nuevo.

Cotizaciones PT-03: adelanto de interfaz con listado administrativo del esquema existente y editor de simulación de líneas, descuentos y afectación. No cambia el porcentaje oficial ni habilita cotizaciones comerciales nuevas; depende de PT-03.1 y PT-03.2.

Cotizaciones: PDF profesional A4 con logo, razón social y RUC de la configuración central; documentos de registros existentes y PDF de prueba de líneas. Sin nuevas migraciones. Pendiente integración del nuevo esquema y revisión visual autenticada.

Cotizaciones: catálogo de repuestos y servicios activos, con precios de referencia y stock consultado; sin reserva ni escritura. XML comercial futuro documentado en [COTIZACION_XML.md](COTIZACION_XML.md).

Cotizaciones: flujo comercial de prueba integrado al editor, versiones, aprobaciones y rechazos, vencimiento, conversión e indicadores locales. No es persistencia ni seguimiento del negocio. Sin SQL nuevo; PT-03 sigue abierto hasta sus dependencias.

PT-10.1: conteo auxiliar por denominación, cálculos en céntimos y explicación de diferencias, sin cambiar RPC de cierre. PDF del cierre vigente disponible; falta persistir y emitir el detalle por denominación. No aumenta el porcentaje operativo.

PT-10: historial administrativo de caja, filtros y paginación; evaluación auxiliar de reapertura y separación simulada de medios. No modifica cierre ni cobros reales.

PT-10.3: laboratorio web de cuentas, depósitos, transferencias y conciliación. Las cuatro partes de PT-10 tienen adelanto web; quedan pendientes las dependencias SQL y pruebas operativas. Sin aumento del porcentaje operativo.

PT-28.1: laboratorio web de adelantos, aplicación a venta, devolución y saldo a favor. Depende de cotización aprobada persistida y SQL; sin cambios operativos ni porcentaje oficial.

PT-15.2: estado de cuenta de ventas por cliente y PDF, lectura de esquema vigente con límites y comprobación de consistencia. Pendiente agregación transaccional y revisión manual. Sin cambios operativos.

PT-28.2: reporte web de CxC con antigüedad, Excel y enlaces a estado de cuenta; pendiente agregación transaccional y revisión operativa.

PT-28.3: laboratorio de ventas/cobros PEN-USD con tasas por operación y saldo en moneda original. PT-28: tres partes con adelanto web, sin cierre operativo. Pendiente integración SQL y criterio contable.

PT-09.1: suspensión local integrada al formulario de mostrador, recuperación y revalidación del catálogo. Sin persistencia centralizada ni cierre operativo; pendiente SQL y prueba manual.

PT-08.1: PDF de orden existente con conciliación de líneas y evaluación auxiliar del tope. Pendiente persistencia de aprobación y revisión autenticada. Porcentajes oficiales sin cambios.

Actas: solicitud del negocio de simplificar formatos, eliminar diagrama y tablas de inspección del documento principal, y listar en salida los servicios ejecutados con la descripción de cotización y conformidad del receptor. Pendiente aprobación del nuevo modelo; no se modifican actas en este bloque.

Prioridad revisada por el negocio: [flujo de taller y documentos](FLUJO_TALLER_PRIORIDAD.md). Actas compactas con detalle de venta verificado y anexo detallado opcional; pendiente cambio de secuencia de ingreso, persistencia por línea y validación de negocio. Sin porcentaje nuevo.

Prioridad esencial: vehículos/taller, catálogo y facturación electrónica. Cotización vinculada a visita real y catálogo; acceso directo a CPE existente desde visita/facturación. Sin cierre operativo ni cambio de porcentajes hasta persistencia y homologación.

Catálogo: corregido guardado de servicios desde formulario, con prueba del RPC real y exportación Excel según rol. Sin cambio de esquema. Pendientes campos de inventario, imágenes y precios mayoristas; porcentaje histórico sin recálculo.

PT-21.4/5: seguimiento de hitos existentes, precarga de descripción para OT, tablero con visitas abiertas y días en taller; salida bloqueada en interfaz si no se puede verificar habilitación. Sin cambios de SQL ni recálculo del porcentaje operativo.

## Base de producción

✅ El 2026-12-03 se aplicaron en Supabase las **18 migraciones** pendientes (`20261202042200` a `20261203001800`) con `supabase/aplicar-produccion-2026-12-03.sql`. `supabase/diagnostico-migraciones.sql` dice qué migraciones tiene la base. Las migraciones nuevas deben aplicarse en producción antes de promover el código que las usa; ese archivo de diagnóstico dice cuáles faltan.

✅ El 2026-12-03 también se aplicaron las 2 migraciones de la fase D (`20261203001900_correccion_registros` y `20261203002000_notas_credito`) con `supabase/aplicar-produccion-fase-d.sql`. El diagnóstico confirma las 27 migraciones del proyecto.

✅ El 2026-12-04 se aplicaron `20261203002200_actas_revision` (revisión, firmante y conformidad en las actas) y `20261203002300_entrega_con_saldo` (bloqueo de entrega con saldo pendiente) con `supabase/aplicar-produccion-actas-entrega.sql`. La base tiene las 30 migraciones del proyecto.

✅ El 2026-12-03 se aplicó `20261203002100_dashboard_anio` (dashboard por año y corrección del doble descuento de devoluciones) con `supabase/aplicar-produccion-dashboard-anio.sql`. La base tiene las 28 migraciones del proyecto.

## Fases siguientes

**El orden de trabajo vigente está en [docs/pt/README.md](pt/README.md)** (32 PT, uno por archivo; los terminados se llaman `*-listo.md`). Prioridad: Fase 1, núcleo del ERP del taller (cotización, caja, bancos, ventas, compras y régimen tributario). Las fases E a H de abajo son el resumen anterior; el detalle y el orden recomendado están en los paquetes de trabajo de [ESTANDAR_ERP.md](ESTANDAR_ERP.md#6-paquetes-de-trabajo-pt-para-llegar-al-100-) (si difieren, manda el orden de docs/pt/README.md).

| Fase | Contenido | Resultado esperado |
|---|---|---|
| A | ✅ Migraciones aplicadas en producción. Falta fijar `feat/sitio-publico` como rama de producción en Vercel | Lo publicado funciona sin promover a mano |
| B | ✅ **PDF de ventas** portado desde `respaldo/erp-integracion-wip` y enlazado desde cada venta | Hecho |
| C | ✅ **Adaptador SUNAT PSE/OSE** con modo simulado, envío, consulta y guía de conexión | Hecho; falta homologar con el proveedor contratado y notas de crédito |
| D | ✅ **Corrección de registros**: clientes, cotizaciones (corregir o rechazar), ventas de taller (anular o devolver y volver a vender), órdenes de compra (corregir o anular antes de recibir) y notas de crédito electrónicas | Hecho. Migraciones `20261203001900` y `20261203002000`, para producción en `supabase/aplicar-produccion-fase-d.sql` |
| E | **Vista Demo/RUC en listados y reportes**, exportación a Excel/CSV (el dashboard ya exporta a Excel) | Ventas totales vs. facturadas en todo el sistema |
| F | Inventario y cotizaciones al estándar: PT-01 a PT-07 de [ESTANDAR_ERP.md](ESTANDAR_ERP.md) | Kardex valorizado, cotizaciones con líneas, transferencias y conteo |
| G | Configuración (empresa, sedes, almacenes, series) y permisos por acción | Sin cambios por SQL |
| H | Crédito y cobranza (si el negocio lo usa) | Venta a crédito con cuotas |
