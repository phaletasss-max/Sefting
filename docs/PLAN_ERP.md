# Plan del ERP Sefting · avance y fases pendientes

Fecha: 2026-12-04 · Rama base: `feat/sistema-fase-2` · Referencia del sistema anterior: [REFERENCIA_SISTEMA_ANTERIOR.md](REFERENCIA_SISTEMA_ANTERIOR.md) · Qué es el 100 % y paquetes de trabajo: [ESTANDAR_ERP.md](ESTANDAR_ERP.md)

## Decisiones tomadas

| Tema | Decisión |
|---|---|
| Ramas `codex/erp-integracion` (Sefting-ERP) y `codex/s2-aislamiento-preview` (Sefting-S2) | Se sigue sobre `feat/sistema-fase-2` (la que está en producción) y se porta lo útil. Los worktrees se retiraron. Sus cambios sin commitear quedaron en las ramas **locales** `respaldo/erp-integracion-wip` y `respaldo/s2-aislamiento-wip`. No se subieron a GitHub porque el repositorio es público. Los datos privados de `legacy-data/` se copiaron a `legacy-data/desde-sefting-erp/` (ignorada por git). |
| Sefting Demo / Sefting RUC | Una sola base. **Demo** = todas las ventas vigentes (internas y fiscales). **RUC** = solo ventas con comprobante **aceptado por SUNAT** en ambiente de producción. Se elige con el selector del dashboard. |
| Emisión SUNAT | Mediante proveedor **PSE/OSE por API**. Se deja un adaptador genérico con modo prueba y una guía para registrar URL y token. |

## Avance estimado por módulo

El porcentaje mide cuánto de la función pedida ya existe en código probado (migración, interfaz y test). No incluye la puesta en producción. Desde el 2026-12-04, cotizaciones e inventario se miden contra el estándar de [ESTANDAR_ERP.md](ESTANDAR_ERP.md), que es más exigente; por eso bajan.

| Módulo | Avance | Qué hay | Qué falta |
|---|---:|---|---|
| Dashboard / vista general | 100 % | Ventas y compras del año, últimos 12 meses (o enero a diciembre de un año cerrado), diferencia mensual en barras a favor y en contra, comparación con el mismo periodo del año anterior, caja del día, enviados a SUNAT, más vendidos, catálogo, CxP, régimen tributario, selector Demo/RUC y de año, exportación a Excel, accesos a cada módulo según el rol | — |
| Catálogo (productos y servicios) | 80 % | Alta, edición, activo/inactivo, SKU y código de barras únicos, auditoría | Imágenes, stock inicial al crear, stock mínimo, precios por mayor |
| Vehículos de entrada (taller) | 95 % | Visitas, órdenes de trabajo, sugerencias de vehículo. Acta de ingreso con revisión de 13 puntos (pintura, parabrisas, aros…), combustible, objetos, llaves y quién entrega. Acta de salida y conformidad con trabajos y productos entregados, conformidad del cliente y firmas de ambas partes, imprimible en A4. No se entrega un vehículo con saldo pendiente sin autorización del administrador | Fotos de daños y firma en pantalla táctil (PT-16); OT completa, tareas y control de calidad (PT-21 a PT-23) |
| Mantenimientos | 75 % | Programación desde la ficha, resolución | Recordatorios fuera del panel, historial importado |
| Cotizaciones | 45 % | Registro desde la visita, PDF, conversión a venta, corrección (vuelve a pedir aprobación), rechazo con retiro del vehículo y acta de salida | Líneas del catálogo, numeración, vigencia, estados y versiones, cotización de mostrador, PDF profesional, seguimiento (PT-03, PT-04) |
| Ventas (comercial) | 80 % | Venta de taller y mostrador, cobros, anulación y devolución de ambas (la visita queda libre para registrar la venta corregida) | Ventas suspendidas, promociones, devolución parcial |
| Compras (comercial) | 80 % | Proveedores, órdenes, corrección y anulación antes de recibir, recepción, pagos, CxP | Devolución a proveedor, CxP manual |
| Caja | 75 % | Turnos, movimientos, pagos a proveedores, efectivo esperado | Reabrir turno, cuentas bancarias |
| Inventario y kardex | 40 % | Stock por almacén, kardex en cantidades, ajustes, descuento por venta, compra y devolución | Kardex valorizado con costo promedio, stock mínimo y alertas, reservas, transferencias, conteo físico, formatos 12.1 y 13.1, costo de ventas (PT-01, PT-02, PT-04 a PT-07) |
| Clientes | 70 % | Directorio, alta desde el vehículo, edición (DNI/RUC sin duplicados), activo/inactivo, historial de compras y vehículos | Fusión de duplicados, saldo por cliente |
| PDF de documentos (factura, boleta, nota interna) | 75 % | Nota de venta interna, boleta y factura en A4 y ticket de 80 mm desde cada venta, con logo, IGV conciliado y total en letras. Boleta/factura se imprimen como borrador hasta que el proveedor devuelva el PDF válido | Hash y QR del proveedor (fase C), PDF de cotización y de compra |
| Integración SUNAT (PSE/OSE) | 85 % | Adaptador JSON estilo Nubefact y modo simulado; boleta, factura y nota de crédito total (tipos 01, 02 y 06) con serie propia; enviar, consultar y guardar respuesta solo desde el servidor; una venta con comprobante aceptado solo se anula con nota de crédito aceptada | Homologar con el proveedor elegido, nota de crédito parcial, comunicación de baja, descarga de XML/CDR al almacenamiento propio |
| Vista Demo / RUC | 50 % | Dashboard y su exportación a Excel | Filtro en listados de ventas, reportes y otras exportaciones |
| Configuración (empresa, sedes, almacenes, series) | 15 % | Régimen tributario | Pantallas de empresa, sedes, almacenes y series |
| Permisos finos | 50 % | 4 roles, MFA de administración, auditoría | Permisos por acción (anular, aprobar) |
| Crédito y cobranza | 0 % | — | Venta a crédito, cuotas, cobro, promesas |

**Avance global estimado: ~68 %** (promedio ponderado por el uso diario: ventas, catálogo, taller, PDF y SUNAT pesan el doble). Sin contar crédito y cobranza, que el negocio aún no confirma: ~72 %. Baja un punto respecto al 2026-12-03 porque cotizaciones e inventario se miden ahora contra el estándar; el taller sube con las actas.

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
