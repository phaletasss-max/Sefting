# Referencia: el sistema anterior de Sefting (Apps Script)

Fecha: 2026-12-04 · Reemplaza a `AUDITORIA_ERP.md` y `PARIDAD.md`

## Para qué sirve este documento

Sefting E.I.R.L. (taller mecánico en Huancayo) trabajaba con un sistema hecho en Google Apps Script («ERP 360»: 40 archivos, unas 13 200 líneas, con hojas de cálculo como base de datos).

**No es un sistema a copiar ni a migrar pantalla por pantalla.** Se usa solo como **referencia**:

- para saber qué funciones usaba el negocio y no olvidar ninguna necesaria;
- para importar sus **datos** (catálogo, existencias, clientes y vehículos) al ERP nuevo, con el importador `npm run import:legacy`;
- para respetar lo que tenga efecto legal, como los correlativos de comprobantes ya emitidos.

El ERP nuevo se diseña según lo que necesita el taller hoy. Lo que debe tener está en [ESTANDAR_ERP.md](ESTANDAR_ERP.md), y el trabajo pendiente en los planes de [docs/pt/](pt/README.md). Si algo del sistema anterior no sirve a un taller, no se hace. Si se puede hacer mejor, se hace mejor, aunque sea distinto.

Leyenda: **Se usa** = el ERP nuevo lo tiene · **Mejor** = el ERP nuevo lo resuelve de otra forma o va más allá · **PT** = está planificado · **No aplica** = no lo necesita un taller · **Por confirmar** = depende de una decisión del negocio

## Funciones del sistema anterior y dónde quedan

| Área | Lo que tenía | En el ERP nuevo | Decisión |
|---|---|---|---|
| Acceso | Login y sesión | Supabase Auth, cambio de contraseña obligatorio, 2FA para administradores | Mejor |
| | Permisos por módulo y acción | 4 roles fijos (admin, vendedor, mecánico, caja) | PT-12 (permisos por acción), PT-31 (rol de almacén) |
| | Usuarios: crear y restablecer clave | Invitación y edición de perfiles | Se usa (no se importan claves antiguas) |
| | — | Auditoría de cada cambio y diagnóstico de la base | Mejor (no existía) |
| Configuración | Empresa, logo y tema | Régimen tributario; el resto por SQL | PT-11, PT-32 |
| | Sedes, almacenes, puntos de venta, cajas | Sedes y almacenes en la base, sin pantallas | PT-02.2, PT-11.2 |
| | Correlativos | Series de comprobantes electrónicos | PT-11.3; los correlativos con efecto ante SUNAT se continúan, no se reinician |
| Productos y servicios | Alta, edición, estado, SKU y código de barras | Alta y edición desde el panel, SKU y código de barras únicos | Se usa |
| | Variantes, presentaciones, imágenes | — | Por confirmar; imágenes en PT-11.4 si se piden |
| Clientes | Alta de cliente y cliente con vehículo | Alta al registrar el vehículo, edición, DNI/RUC sin duplicados, activo/inactivo | Se usa |
| | — | Notas, etiquetas, varios propietarios, estado de cuenta | PT-15, PT-27 |
| Taller | Vehículos, mantenimientos, mantenimiento desde venta | Visitas, actas de ingreso y salida con revisión y firmas, OT, garantía, repuestos, mantenimientos programados, bloqueo de entrega con saldo | Mejor |
| | — | OT completa, fotos, tareas y cronómetro, control de calidad, portal y WhatsApp | PT-16, PT-21 a PT-26 |
| Ventas | Punto de venta y venta detallada | Venta de mostrador y de taller, cobros, anulación y devolución | Se usa |
| | Cotizaciones de venta | Cotización de la visita (texto y monto) | PT-03 (cotización con líneas, también de mostrador) |
| | Ventas suspendidas | — | PT-09.1 |
| | Promociones | Descuento manual por línea | Por confirmar; el control de descuentos está en PT-29 |
| | Delivery | — | No aplica a un taller |
| Crédito | Venta a crédito, cuotas, gestiones de cobranza | — | Por confirmar (PT-19); cuentas por cobrar y adelantos en PT-28 |
| Inventario | Stock por almacén, kardex, ajustes | Stock por almacén, kardex en cantidades, ajustes | Se usa; PT-01 lo valoriza |
| | Transferencias, conteos | — | PT-05, PT-06 |
| | Cuarentena | — | No aplica por ahora |
| | — | Reservas al aprobar, stock mínimo, sin stock negativo | PT-02, PT-04 |
| Compras | Proveedores, órdenes, recepción, pagos | Proveedores, compras con recepción, pagos, cuentas por pagar | Se usa |
| | Orden con aprobación, CxP manual | — | PT-08 |
| Caja y finanzas | Sesiones, movimientos, gastos, pagos | Turnos, movimientos, egresos, pagos a proveedores, efectivo esperado | Se usa |
| | Cuentas financieras y sus movimientos | — | PT-10.3 (cuentas bancarias) |
| | Reapertura de caja | — | PT-10.2 |
| Facturación | — (no existía) | Boleta, factura y nota de crédito por PSE/OSE, PDF A4 y ticket | Mejor (nuevo) |
| Reportes | Dashboard, reportes, exportación a Sheets | Dashboard por año, Demo/RUC, exportación a Excel | Se usa; PT-07, PT-13 y PT-32 completan |

## Hojas del sistema anterior y qué pasa con sus datos

| Hoja | Destino en el ERP nuevo | Datos |
|---|---|---|
| Config, Sedes | `empresa`, `sedes` | Importados |
| Productos, Stock | `productos`, `existencias` | Importados; el stock pasa a saldo inicial del kardex en PT-01.2 |
| Clientes, Vehiculos, Mantenimientos | `clientes`, `vehiculos`, `mantenimientos` | Se importan o se registran al atender; por confirmar el historial de mantenimientos |
| Cotizaciones, Ventas, VentaItems, Devoluciones | `cotizaciones`, `ventas_taller` y sus tablas | Histórico solo de consulta si se decide importarlo |
| Usuarios | Supabase Auth y `perfiles` | Se crean de nuevo; **no** se importan contraseñas ni hashes |
| Auditoria | `auditoria` | Empieza en el ERP nuevo |
| Correlativos | Series de comprobantes | Se continúan si hubo comprobantes electrónicos con esas series |
| Suspendidas, Promociones, Deliveries, Creditos, Cuotas, GestionesCobranza | — | Según la decisión de cada función (tabla anterior) |
| Kardex, Almacenes, Transferencias, Conteos, Recepciones, OrdenesCompra, CuentasPorPagar, PagosProveedor, CuentasFinancieras, MovimientosCuentas, Cajas, PuntosVenta, SesionesCaja, MovimientosCaja, Pagos, Gastos, IngresosPorTipo | Sus módulos del ERP nuevo | El ERP nuevo empieza con sus propios movimientos; el histórico no se importa salvo que el negocio lo pida |

## Cómo se usa esta referencia al trabajar un PT

- Antes de diseñar una función, revisa si el sistema anterior la tenía y cómo la usaba el taller (en la copia local de `appscripts/`, que no está en el repositorio). Tómala como pista de la necesidad, no como especificación.
- La especificación es el PT y el estándar. Si el sistema anterior hacía algo distinto, manda el PT.
- Si aparece una función del sistema anterior que no está en ningún PT y el taller la necesita, se agrega como parte nueva del PT que corresponda.
