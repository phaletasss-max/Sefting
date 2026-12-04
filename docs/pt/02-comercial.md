# Zona 2 · Comercial

Módulos: cotizaciones, ventas, descuentos y clientes. Estándar: [ESTANDAR_ERP.md § 2](../ESTANDAR_ERP.md#2-estándar-de-cotizaciones).

Código actual de la zona:

- Base: `cotizaciones` (en `20261202040630_0_taller.sql`: una por visita, `descripcion` y `subtotal`, IGV calculado), `20261203000400_ventas_taller.sql`, `20261203000800_ventas_mostrador.sql`, `20261203001100_devoluciones_mostrador.sql`, `20261203001900_correccion_registros.sql` (`editar_cotizacion`, anulación de ventas, `actualizar_cliente`), `20261203002000_notas_credito.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/cotizaciones/`, `ventas/` (`nueva`, `mostrador`, `[id]`, `[id]/devolucion`, `[id]/pdf`), `clientes/`, y la visita en `taller/visita/[id]/`.
- Lógica compartida: `src/lib/sistema/ventas.ts`, `src/lib/sistema/documentos-venta/`.
- Tests: `scripts/ventas-taller.test.ts`, `ventas-mostrador.test.ts`, `correccion-registros.test.ts`, `documentos-venta.test.ts`.

---

## PT-03 · Cotizaciones con líneas

### PT-03.1 ⬜ Esquema nuevo de cotización

- **Base:** nueva tabla `cotizaciones_erp` (número correlativo `COT-000001` con secuencia propia, versión, origen `taller` o `mostrador`, `visita_id` opcional, cliente, vendedor, fecha, `vence` (7 días por defecto), estado, condiciones, garantía, totales) y `cotizacion_lineas_erp` (producto o servicio del catálogo o línea libre, cantidad, unidad, precio con IGV, descuento, afectación gravado/exonerado, totales por línea). Los totales los calcula la base.
- **Migración de datos:** cada `cotizaciones` existente pasa a `cotizaciones_erp` como versión 1 con una línea libre (su descripción y subtotal), con el mismo estado (aprobada, rechazada o enviada). La tabla vieja queda de solo lectura.
- **Test:** `scripts/cotizaciones-erp.test.ts`: totales e IGV por línea, redondeo a 2 decimales, migración de una cotización existente.
- **Depende de:** —
- **Hecho cuando:** las cotizaciones existentes se ven igual que antes desde el esquema nuevo.

### PT-03.2 ⬜ Estados y versiones

- **Base:** funciones `crear_cotizacion`, `guardar_borrador`, `enviar_cotizacion`, `aprobar_cotizacion` (quién, cuándo, medio: firma, WhatsApp, correo, llamada), `rechazar_cotizacion` (motivo obligatorio), y una tarea que marca `vencida` al consultar. Editar una enviada crea una versión nueva y deja la anterior de consulta. Una aprobada no se edita.
- **Test:** cada transición válida e inválida; una aprobada rechaza la edición.
- **Depende de:** PT-03.1
- **Hecho cuando:** el test cubre las 6 transiciones y las inválidas.

### PT-03.3 ⬜ Pantalla de cotización

- **Interfaz:** `cotizaciones/nueva` y `cotizaciones/[id]`: buscador de productos y servicios (usar `buscar_stock_erp` y el catálogo de servicios), líneas editables con totales en vivo (el total oficial lo da la base), vigencia, condiciones; botones según el estado. Listado con filtros por estado, vendedor y fechas, y «por vencer».
- **Depende de:** PT-03.2
- **Hecho cuando:** se crea, envía y aprueba una cotización de 3 líneas desde la pantalla.

### PT-03.4 ⬜ Cotización desde la visita del taller

- **Interfaz:** en `taller/visita/[id]` el paso «Registrar cotización» abre la cotización con líneas (origen taller, con vehículo). `avanzar_visita` pasa a «aprobado» cuando la cotización se aprueba.
- **Test:** `sistema-taller` y `actas-revision` siguen pasando con el flujo nuevo.
- **Depende de:** PT-03.3
- **Hecho cuando:** el flujo del taller usa la cotización con líneas de punta a punta.

### PT-03.5 ⬜ Conversión a venta

- **Base:** `convertir_cotizacion(p_id)` crea la venta (taller o mostrador) con las mismas líneas y totales; la cotización queda `convertida` y enlazada a la venta.
- **Test:** los totales de la venta son iguales a los de la cotización.
- **Depende de:** PT-03.3
- **Hecho cuando:** una cotización de mostrador aprobada se convierte en venta con un clic.

### PT-03.6 ⬜ PDF profesional

- **Interfaz:** `src/lib/sistema/cotizacion-pdf.ts` con pdf-lib, en el estilo de `actas-pdf.ts`: logo, número y versión, cliente, vehículo, líneas, descuentos, subtotal, IGV, total, vigencia, condiciones, garantía, cuenta bancaria y firma de aceptación. Reemplaza la cotización de `documento/[tipo]/[id]/route.ts`.
- **Depende de:** PT-03.2
- **Hecho cuando:** el PDF se imprime en una hoja A4 y cuadra con la pantalla.

### PT-03.7 ⬜ Seguimiento en el dashboard

- **Base:** tasa de aprobación (aprobadas / enviadas), tiempo promedio de respuesta y cotizaciones por vencer, por mes y por vendedor.
- **Interfaz:** tarjeta en el dashboard y columna en la exportación.
- **Depende de:** PT-03.2
- **Hecho cuando:** el dashboard muestra la tasa de aprobación del mes.

---

## PT-04 · Reservas y consumo

### PT-04.1 ⬜ Reserva al aprobar

- **Base:** `reservas_stock_erp` (producto, almacén, cantidad, origen cotización u OT, estado activa → consumida o liberada). Aprobar una cotización reserva sus repuestos; rechazarla, vencerla o anularla libera la reserva.
- **Test:** disponible = físico − reservado; no se vende en mostrador lo reservado.
- **Depende de:** PT-03.2, PT-02.3
- **Hecho cuando:** un repuesto reservado no se puede vender en mostrador.

### PT-04.2 ⬜ Consumo en la OT

- **Base:** los repuestos de taller (hoy en `20261203001200_repuestos_taller.sql`) salen como consumo código 10 al costo promedio y consumen la reserva.
- **Depende de:** PT-04.1, PT-01.3
- **Hecho cuando:** el kardex muestra el consumo con el número de OT.

### PT-04.3 ⬜ Disponible en pantallas

- **Interfaz:** inventario, venta de mostrador y cotización muestran físico, reservado y disponible.
- **Depende de:** PT-04.1
- **Hecho cuando:** las tres pantallas muestran el disponible.

---

## PT-09 · Ventas completas

### PT-09.1 ⬜ Ventas suspendidas

- **Base:** guardar una venta de mostrador sin cobrar ni mover stock, y retomarla después (solo quien la creó o admin).
- **Interfaz:** botón «Suspender» y lista de suspendidas en `ventas/mostrador`.
- **Depende de:** —
- **Hecho cuando:** una venta suspendida se retoma y se cobra.

### PT-09.2 ⬜ Devolución parcial

- **Base:** devolver parte de las unidades de una venta (taller o mostrador), reponer stock al costo de salida y ajustar el saldo y los cobros.
- **Test:** devolver 1 de 3 unidades.
- **Depende de:** PT-01.3
- **Hecho cuando:** el stock sube 1 y la venta queda con 2 unidades.

### PT-09.3 ⬜ Nota de crédito parcial

- **Base:** la devolución parcial de una venta con comprobante aceptado emite una NC parcial (tipo 07 o 06 según el proveedor) por el importe devuelto.
- **Depende de:** PT-09.2, PT-14.1
- **Hecho cuando:** el proveedor acepta la NC parcial en el ambiente de pruebas.

---

## PT-29 · Descuentos con autorización

### PT-29.1 ⬜ Tope configurable

- **Base:** parámetro `descuento_maximo_sin_autorizacion` (por defecto 10 %). Una cotización o venta con un descuento mayor queda `pendiente de autorización`.
- **Depende de:** PT-03.2, PT-11.1
- **Hecho cuando:** un descuento de 15 % no se puede enviar ni cobrar sin autorización.

### PT-29.2 ⬜ Autorizar descuentos

- **Base y pantalla:** el admin ve los descuentos pendientes y los aprueba o rechaza con motivo; queda en auditoría.
- **Depende de:** PT-29.1
- **Hecho cuando:** el descuento aprobado deja continuar la cotización o la venta.

---

## PT-15 · Clientes completos

### PT-15.1 ⬜ Fusión de duplicados

- **Base:** `fusionar_clientes(p_conservar, p_eliminar)` (solo admin): mueve vehículos, visitas, ventas y cotizaciones al cliente conservado y desactiva el otro, con auditoría.
- **Test:** después de fusionar, el cliente conservado tiene todo el historial.
- **Depende de:** —
- **Hecho cuando:** se fusionan dos clientes desde `clientes/`.

### PT-15.2 ⬜ Estado de cuenta

- **Base:** saldo por cliente (ventas − cobros − notas de crédito) y movimientos por fecha.
- **Interfaz:** pestaña «Estado de cuenta» en el cliente, con PDF.
- **Depende de:** —
- **Hecho cuando:** el saldo del cliente cuadra con sus ventas y cobros.

---

## PT-27 (parte cliente) · Ficha de cliente

### PT-27.1 ⬜ Datos de contacto y etiquetas

- **Base:** en `clientes`: `whatsapp`, `correo`, `direccion`, `notas_internas` y `etiquetas` (frecuente, flota, moroso, más las que se creen).
- **Interfaz:** edición en `clientes/` y filtro por etiqueta.
- **Test:** `correccion-registros`: se guardan y validan (correo válido, WhatsApp con prefijo 51).
- **Depende de:** —
- **Hecho cuando:** el listado de clientes filtra por etiqueta.

### PT-27.2 ⬜ Historial completo del cliente

- **Interfaz:** en el cliente, pestañas de vehículos, cotizaciones, ventas, cobros y deuda pendiente.
- **Depende de:** PT-27.1, PT-15.2
- **Hecho cuando:** desde el cliente se llega a cualquier documento suyo.
