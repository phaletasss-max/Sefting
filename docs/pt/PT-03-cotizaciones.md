# PT-03 · Cotizaciones con líneas

|           |                                                                      |
| --------- | -------------------------------------------------------------------- |
| Estado    | 🟨 en curso · cotizaciones con líneas integradas a visitas           |
| Prioridad | Fase 1 · Núcleo: cotización, caja, bancos, ventas, compras y régimen |
| Zona      | Zona 2 · Comercial                                                   |
| Partes    | 7                                                                    |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

Módulos: cotizaciones, ventas, descuentos y clientes. Estándar: [ESTANDAR_ERP.md § 2](../ESTANDAR_ERP.md#2-estándar-de-cotizaciones).

Código actual de la zona:

- Base: `cotizaciones` (en `20261202040630_0_taller.sql`: una por visita, `descripcion` y `subtotal`, IGV calculado), `20261203000400_ventas_taller.sql`, `20261203000800_ventas_mostrador.sql`, `20261203001100_devoluciones_mostrador.sql`, `20261203001900_correccion_registros.sql` (`editar_cotizacion`, anulación de ventas, `actualizar_cliente`), `20261203002000_notas_credito.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/cotizaciones/`, `ventas/` (`nueva`, `mostrador`, `[id]`, `[id]/devolucion`, `[id]/pdf`), `clientes/`, y la visita en `taller/visita/[id]/`.
- Lógica compartida: `src/lib/sistema/ventas.ts`, `src/lib/sistema/documentos-venta/`.
- Tests: `scripts/ventas-taller.test.ts`, `ventas-mostrador.test.ts`, `correccion-registros.test.ts`, `documentos-venta.test.ts`.

## Partes

### PT-03.1 ✅ Esquema nuevo de cotización

- **Base:** nueva tabla `cotizaciones_erp` (número correlativo `COT-000001` con secuencia propia, versión, origen `taller` o `mostrador`, `visita_id` opcional, cliente, vendedor, fecha, `vence` (7 días por defecto), estado, condiciones, garantía, totales) y `cotizacion_lineas_erp` (producto o servicio del catálogo o línea libre, cantidad, unidad, precio con IGV, descuento, afectación gravado/exonerado, totales por línea). Los totales los calcula la base.
- **Migración de datos:** cada `cotizaciones` existente pasa a `cotizaciones_erp` como versión 1 con una línea libre (su descripción y subtotal), con el mismo estado (aprobada, rechazada o enviada). La tabla vieja queda de solo lectura.
- **Test:** `scripts/cotizaciones-erp.test.ts`: totales e IGV por línea, redondeo a 2 decimales, migración de una cotización existente.
- **Depende de:** —
- **Hecho cuando:** las cotizaciones existentes se ven igual que antes desde el esquema nuevo.
- La migración `20261206000100_cotizaciones_erp` conserva los UUID, los importes y el estado de cada cotización histórica. Los presupuestos globales del taller operan sobre el esquema nuevo. El editor guarda por RPC borradores de taller y mostrador con líneas de catálogo o libres. El listado y el detalle consultan los importes calculados en SQL. [SQL pendiente de producción](../SQL_PENDIENTES.md)
- Chrome contra PGlite verificó el guardado, la conservación de los datos tras un error de SQL y la consulta tras recargar. Se revisaron los accesos por rol y el detalle en tema claro de escritorio y oscuro a 390 px.

### PT-03.2 ✅ Estados y versiones

- **Base:** funciones `crear_cotizacion`, `guardar_borrador`, `enviar_cotizacion`, `aprobar_cotizacion` (quién, cuándo, medio: firma, WhatsApp, correo, llamada), `rechazar_cotizacion` (motivo obligatorio), y una tarea que marca `vencida` al consultar. Editar una enviada crea una versión nueva y deja la anterior de consulta. Una aprobada no se edita.
- **Test:** cada transición válida e inválida; una aprobada rechaza la edición.
- **Depende de:** PT-03.1
- **Hecho cuando:** el test cubre las 6 transiciones y las inválidas.
- El borrador admite edición. Al cambiar una enviada o renovar una vencida se abre una nueva versión del mismo número y se conserva la anterior para consulta. La vigencia se evalúa en la fecha de Lima.
- El panel registra el envío, la aprobación con nombre y medio, y el rechazo con motivo. PGlite cubre los estados, la conservación del historial, los permisos y los reintentos. [SQL pendiente de producción](../SQL_PENDIENTES.md)

### PT-03.3 ✅ Pantalla de cotización

- **Interfaz:** `cotizaciones/nueva` y `cotizaciones/[id]`: buscador de productos y servicios (usar `buscar_stock_erp` y el catálogo de servicios), líneas editables con totales en vivo (el total oficial lo da la base), vigencia, condiciones; botones según el estado. Listado con filtros por estado, vendedor y fechas, y «por vencer».
- **Depende de:** PT-03.2
- **Hecho cuando:** se crea, envía y aprueba una cotización de 3 líneas desde la pantalla.

- El editor actualiza el subtotal, IGV y total por línea y por cotización con el mismo cálculo SQL del guardado. El listado filtra por estado, vendedor y fecha. «Por vencer» muestra las enviadas vigentes que vencen hoy o en los próximos tres días en Lima.
- En Chrome con datos ficticios se creó, envió y aprobó una cotización con un repuesto, un servicio y una línea libre exonerada. La vista previa y el guardado coincidieron en S/ 92,71. Se comprobó el listado y el editor en escritorio claro y en móvil oscuro de 390 px.

### PT-03.4 ✅ Cotización desde la visita del taller

- **Interfaz:** en `taller/visita/[id]` el paso «Registrar cotización» abre la cotización con líneas (origen taller, con vehículo). `avanzar_visita` pasa a «aprobado» cuando la cotización se aprueba.
- **Test:** `sistema-taller` y `actas-revision` siguen pasando con el flujo nuevo.
- **Depende de:** PT-03.3
- **Hecho cuando:** el flujo del taller usa la cotización con líneas de punta a punta.

- Desde la visita se registra una cotización con su cliente y vehículo. El envío pasa la visita a cotizada. La aprobación guarda la versión autorizada y cambia la visita a aprobada en la misma transacción. La orden se puede generar desde esa aprobación y la entrega comprueba el saldo.
- Los presupuestos globales de visitas anteriores siguen su flujo histórico. La recepción preliminar y la ejecución por línea se integran en los PT de taller.
- Chrome con datos ficticios verificó la creación desde una visita, el envío, la aprobación y la generación de la orden con las líneas autorizadas. La entrega quedó bloqueada por el saldo. Se revisaron escritorio claro y móvil oscuro.

### PT-03.5 ✅ Conversión a venta

- **Base:** `convertir_cotizacion(p_id)` crea la venta (taller o mostrador) con las mismas líneas y totales; la cotización queda `convertida` y enlazada a la venta.
- **Test:** los totales de la venta son iguales a los de la cotización.
- **Depende de:** PT-03.3
- **Hecho cuando:** una cotización de mostrador aprobada se convierte en venta con un clic.
- Migración `20261207060000_convertir_cotizacion` (`convertir_cotizacion(uuid)`, columna `cotizaciones_erp.venta_id`, enlace en `resumen_cotizaciones_erp` y liberación a `aprobada` si la venta se anula sin cobros). Interfaz en `cotizaciones/[id]` con botón «Convertir a venta» y enlace directo entre cotización y venta. Validado con PGlite (`scripts/convertir-cotizacion.test.ts`), `npm test`, `typecheck`, `lint` y `build`. [SQL pendiente de producción](../SQL_PENDIENTES.md)

### PT-03.6 🟨 PDF profesional

- **Interfaz:** `src/lib/sistema/cotizacion-pdf.ts` con pdf-lib, en el estilo de `actas-pdf.ts`: logo, número y versión, cliente, vehículo, líneas, descuentos, subtotal, IGV, total, vigencia, condiciones, garantía, cuenta bancaria y firma de aceptación. Reemplaza la cotización de `documento/[tipo]/[id]/route.ts`.
- **Depende de:** PT-03.2
- **Hecho cuando:** el PDF se imprime en una hoja A4 y cuadra con la pantalla.

- **Avance:** PDF A4 oficial por UUID de versión en cotizaciones/[id]/pdf: lee líneas e importes de la vista existente, concilia centavos, muestra estado, versión, vigencia, condiciones, garantía, datos de cliente/vehículo y cuentas bancarias configuradas. No recalcula totales ni ofrece firma de aceptación de una versión vencida, reemplazada o cerrada. Accesos desde detalle, listado y taller. Se conserva la ruta histórica por visita; sin SQL nuevo. Pruebas del adaptador contra la vista real en PGlite, rechazo de datos inconsistentes, ocho líneas en A4 y paginación de 100 líneas. Revisión visual de A4 con datos ficticios completada; pendiente recorrido autenticado.

### PT-03.7 🟨 Seguimiento en el dashboard

- **Base:** tasa de aprobación (aprobadas / enviadas), tiempo promedio de respuesta y cotizaciones por vencer, por mes y por vendedor.
- **Interfaz:** tarjeta en el dashboard y columna en la exportación.
- **Depende de:** PT-03.2
- **Hecho cuando:** el dashboard muestra la tasa de aprobación del mes.

- PT-03.7: indicadores de versiones enviadas por mes en Lima y vendedor, aprobaciones/convertidas, horas promedio hasta respuesta, próximas a vencer dentro de la cohorte y exportación Excel integrada y separada. Lectura de columnas existentes, sin SQL nuevo; pendiente revisión autenticada. No se cuenta como aprobación la versión reemplazada ni como envío el presupuesto global histórico. Prueba adicional contra una cotización enviada y aprobada en PGlite: dashboard y Excel coinciden; el mecánico no lee las filas. Pendiente recorrido autenticado.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-03-cotizaciones-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).

### Ampliación prioritaria por línea (2026-12-11)

Candidato de revisión persistente de ejecución/ diferimiento, con alcance vigente y motivos, posterior a calidad. Ver [FLUJO_TALLER_PRIORIDAD.md](../FLUJO_TALLER_PRIORIDAD.md). No cambia el cierre anterior ni permite facturar solo líneas realizadas todavía; pendiente CI y conversión definitiva. No cierre adicional.

Candidato de integración (2026-12-11): cierre transaccional por líneas de principal o adicionales a partir de la última revisión, con guardia de venta ordinaria si hay diferimientos o alcance cambiado. Interruptor deshabilitado por defecto; CPE y anulación consolidada siguen bloqueados. Ver flujo prioritario; no cierre oficial.
