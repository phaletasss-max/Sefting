# Auditoría ERP — Sistema Sefting vs. ERP 360 (Apps Script)

Fecha: 2026-12-03 · Versión auditada: `fc8ae58` (producción) · Fuente anterior: `appscripts/` (40 archivos, ~13 200 líneas)

## Resumen

El sistema nuevo (Next.js + Supabase) ya cubre el **núcleo del taller** (visitas, vehículos, mantenimientos, órdenes de trabajo, actas), **ventas de taller y mostrador**, **caja por turnos**, **compras con recepción y pago**, **kardex** y **facturación interna/CPE**. Lo que falta respecto al ERP anterior es sobre todo la **gestión de maestros** (crear y editar productos, servicios y clientes desde la interfaz), el **crédito y la cobranza**, la **logística de inventario** (transferencias, conteos, cuarentena) y la **configuración** (sedes, almacenes, cajas, permisos finos).

Leyenda: ✅ cubierto · 🟡 parcial · ❌ falta · ➖ no aplica / decisión de negocio

## Matriz por módulo

| Módulo | Función en Apps Script | Sistema nuevo | Estado |
|---|---|---|---|
| **Acceso** | `login`, `logout`, sesión | `login`, `logout`, recuperación, TOTP (2FA), cambio de clave | ✅ (mejor que el anterior) |
| | Matriz de permisos por módulo y acción (`matrizPermisos_`, `guardarPermisos_`) | 4 roles fijos: admin, vendedor, mecánico, caja | 🟡 sin permisos finos por acción |
| | Usuarios: crear, resetear clave | `inviteProfile`, `editProfile` | ✅ |
| **Configuración** | Empresa, tema, logo (`guardarConfig_`, `guardarTemaEmpresa_`) | Tabla `empresa`; sin pantalla de edición | 🟡 |
| | Sedes, almacenes, puntos de venta, cajas registradoras | `sedes` y almacenes existen en BD; sin pantallas de alta/edición | ❌ |
| | Instalador y datos demo | Migraciones SQL + `import:legacy` | ➖ |
| **Productos** | Crear/editar producto, variantes, presentaciones, EAN, SKU, imágenes | Solo búsqueda de repuestos (`/productos`); catálogo se importa | ❌ alta/edición desde la interfaz |
| | Activar/desactivar producto | — | ❌ |
| **Servicios** | Crear/editar servicio, cambiar estado | Lista de solo lectura (`/servicios`) | ❌ edición |
| **Clientes** | Crear cliente, cliente con vehículo | Se crean al registrar vehículo (`registrar_vehiculo`); directorio con búsqueda | 🟡 sin edición directa |
| **Crédito y cobranza** | Venta a crédito con plan de cuotas, validación de límite | — | ❌ |
| | Cobrar cuota, promesa de pago, gestión, reprogramar, castigar, bloquear cliente | — | ❌ |
| **Punto de venta** | Confirmar venta (carrito, precios por presentación) | Venta de mostrador y venta de taller | ✅ |
| | Ventas suspendidas (guardar y retomar) | — | ❌ |
| | Cotizaciones de venta (crear, aprobar) | Cotizaciones de servicio (lectura) y conversión a venta | 🟡 sin crear/editar cotización |
| | Anular venta | `anularMostrador` (mostrador) | 🟡 venta de taller sin anulación |
| | Devoluciones | `registrarDevolucion` (mostrador) | ✅ |
| | Promociones y descuentos automáticos | Descuento manual por línea | ❌ promociones |
| **Delivery** | Crear envío, estados, devolución por delivery | — | ➖ (verificar si el taller lo usa) |
| **Inventario** | Stock por almacén, kardex | `buscar_stock_erp`, `kardex_stock_erp` | ✅ |
| | Ajuste manual | `registrarAjuste` | ✅ |
| | Transferencias entre almacenes (crear/recibir) | — | ❌ |
| | Conteo físico con aprobación/rechazo | — | ❌ |
| | Cuarentena (liberar stock) | — | ❌ |
| | Reservas de stock | — | ❌ |
| **Compras** | Proveedor, compra, recepción, pago | `crearProveedor`, `crearCompra`, `recibirCompra`, `pagarCompra` | ✅ |
| | Orden de compra con aprobación (estados) | Compra directa sin flujo de aprobación | 🟡 |
| | Devolución a proveedor | — | ❌ |
| | Registrar CxP manual (sin compra) | Solo CxP derivada de compras (`/cxp`) | 🟡 |
| **Caja** | Abrir, cerrar, movimientos | `abrirTurno`, `cerrarTurno`, `registrarMovimiento` | ✅ |
| | Reabrir caja (con aprobación) | — | ❌ |
| | Gastos | Movimiento de egreso | ✅ |
| | Cuentas bancarias y sus movimientos | — | ❌ |
| **Facturación** | — (no existía) | Documentos internos, PDF/XML, series y estados CPE | ✅ nuevo |
| **Taller** | Vehículos, mantenimientos, mantenimiento desde venta | Visitas, OT, mantenimientos programados, actas, repuestos de taller | ✅ (más completo) |
| **Reportes** | Dashboard KPI, reportes, exportar a Sheets | Inicio con indicadores y resultados mensuales, reporte de taller | 🟡 sin exportación (CSV/Excel) |
| **Auditoría** | — | Tabla `auditoria` + pantalla en Seguridad | ✅ nuevo |
| **Diagnóstico** | — | `diagnostico_erp` | ✅ nuevo |

## Riesgos detectados

1. **Migraciones pendientes en producción.** El código desplegado (`fc8ae58`) depende de 13 migraciones (`20261203000100` a `20261203001400`) que no se han aplicado. Ventas, caja, compras, devoluciones, diagnóstico y resultados mensuales pueden fallar hasta aplicarlas.
2. **Maestros sin interfaz.** Sin alta/edición de productos y servicios, cualquier cambio de precio o artículo nuevo exige tocar la base directamente o reimportar.
3. **Permisos gruesos.** Los 4 roles no distinguen crear, aprobar o anular; en el ERP anterior anular, reabrir caja o castigar deuda exigían permiso de aprobación.
4. **Sin crédito.** Si el negocio vendía al crédito, hoy no hay forma de registrarlo ni de cobrar cuotas.
5. **Rama de producción en Vercel.** Ningún push publica solo; hay que promover a mano (con 2FA). Conviene fijar `feat/sitio-publico` como rama de producción.

## Orden sugerido para portar

| Prioridad | Bloque | Motivo |
|---|---|---|
| 1 | Alta/edición de **productos y servicios** (precios, estado, códigos) | Uso diario; hoy no se puede hacer desde el sistema |
| 2 | **Edición de clientes** y **anulación de venta de taller** | Corrección de errores operativos |
| 3 | **Crédito y cobranza** (venta a crédito, cuotas, cobro) | Solo si el negocio lo usa |
| 4 | **Inventario**: transferencias y conteo físico | Necesario con más de un almacén |
| 5 | **Configuración**: sedes, almacenes, cajas, empresa | Hoy se hace por SQL |
| 6 | **Permisos por acción** (anular/aprobar) | Control interno |
| 7 | Cotizaciones de venta, ventas suspendidas, promociones, devolución a proveedor, cuentas bancarias, reapertura de caja, exportación de reportes | Complementos |
| — | Delivery | Confirmar si aplica a un taller |
