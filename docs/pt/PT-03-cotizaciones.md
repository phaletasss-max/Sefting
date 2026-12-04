# PT-03 · Cotizaciones con líneas

| | |
|---|---|
| Estado | 🟨 adelanto web; dependencias SQL pendientes |
| Prioridad | Fase 1 · Núcleo: cotización, caja, bancos, ventas, compras y régimen |
| Zona | Zona 2 · Comercial |
| Partes | 7 |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

Módulos: cotizaciones, ventas, descuentos y clientes. Estándar: [ESTANDAR_ERP.md § 2](../ESTANDAR_ERP.md#2-estándar-de-cotizaciones).

Código actual de la zona:

- Base: `cotizaciones` (en `20261202040630_0_taller.sql`: una por visita, `descripcion` y `subtotal`, IGV calculado), `20261203000400_ventas_taller.sql`, `20261203000800_ventas_mostrador.sql`, `20261203001100_devoluciones_mostrador.sql`, `20261203001900_correccion_registros.sql` (`editar_cotizacion`, anulación de ventas, `actualizar_cliente`), `20261203002000_notas_credito.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/cotizaciones/`, `ventas/` (`nueva`, `mostrador`, `[id]`, `[id]/devolucion`, `[id]/pdf`), `clientes/`, y la visita en `taller/visita/[id]/`.
- Lógica compartida: `src/lib/sistema/ventas.ts`, `src/lib/sistema/documentos-venta/`.
- Tests: `scripts/ventas-taller.test.ts`, `ventas-mostrador.test.ts`, `correccion-registros.test.ts`, `documentos-venta.test.ts`.

## Partes

### PT-03.1 ⬜ Esquema nuevo de cotización

- **Base:** nueva tabla `cotizaciones_erp` (número correlativo `COT-000001` con secuencia propia, versión, origen `taller` o `mostrador`, `visita_id` opcional, cliente, vendedor, fecha, `vence` (7 días por defecto), estado, condiciones, garantía, totales) y `cotizacion_lineas_erp` (producto o servicio del catálogo o línea libre, cantidad, unidad, precio con IGV, descuento, afectación gravado/exonerado, totales por línea). Los totales los calcula la base.
- **Migración de datos:** cada `cotizaciones` existente pasa a `cotizaciones_erp` como versión 1 con una línea libre (su descripción y subtotal), con el mismo estado (aprobada, rechazada o enviada). La tabla vieja queda de solo lectura.
- **Test:** `scripts/cotizaciones-erp.test.ts`: totales e IGV por línea, redondeo a 2 decimales, migración de una cotización existente.
- **Depende de:** —
- **Hecho cuando:** las cotizaciones existentes se ven igual que antes desde el esquema nuevo.

### PT-03.2 🟨 Estados y versiones

- **Base:** funciones `crear_cotizacion`, `guardar_borrador`, `enviar_cotizacion`, `aprobar_cotizacion` (quién, cuándo, medio: firma, WhatsApp, correo, llamada), `rechazar_cotizacion` (motivo obligatorio), y una tarea que marca `vencida` al consultar. Editar una enviada crea una versión nueva y deja la anterior de consulta. Una aprobada no se edita.
- **Test:** cada transición válida e inválida; una aprobada rechaza la edición.
- **Depende de:** PT-03.1
- **Hecho cuando:** el test cubre las 6 transiciones y las inválidas.

### PT-03.3 🟨 Pantalla de cotización

- **Interfaz:** `cotizaciones/nueva` y `cotizaciones/[id]`: buscador de productos y servicios (usar `buscar_stock_erp` y el catálogo de servicios), líneas editables con totales en vivo (el total oficial lo da la base), vigencia, condiciones; botones según el estado. Listado con filtros por estado, vendedor y fechas, y «por vencer».
- **Depende de:** PT-03.2
- **Hecho cuando:** se crea, envía y aprueba una cotización de 3 líneas desde la pantalla.

- **Adelanto web:** listado del esquema antiguo con filtros, paginación y columnas; editor local de líneas libres con cálculo estimativo, sin operaciones de escritura. No se da por cumplida la dependencia PT-03.1/2. Catálogo real en consulta: productos y servicios activos mediante listar_productos_erp, existencias mediante buscar_stock_erp, sin reservas. Precio editable referencial; no se conserva aún el identificador de catálogo en el documento. Faltan persistencia y transiciones.

### PT-03.4 🟨 Cotización desde la visita del taller

- **Interfaz:** en `taller/visita/[id]` el paso «Registrar cotización» abre la cotización con líneas (origen taller, con vehículo). `avanzar_visita` pasa a «aprobado» cuando la cotización se aprueba.
- **Test:** `sistema-taller` y `actas-revision` siguen pasando con el flujo nuevo.
- **Depende de:** PT-03.3
- **Hecho cuando:** el flujo del taller usa la cotización con líneas de punta a punta.

- Integración de lectura: editor desde visita ingresada/cotizada con cliente/vehículo recuperados del RPC existente y referencia de catálogo conservada por línea. PDF de borrador reconsulta la visita en servidor. No permite editar una aprobada ni presenta un borrador como cotización oficial. Faltan persistencia, versión, aprobación y conversión SQL.

### PT-03.5 🟨 Conversión a venta

- **Base:** `convertir_cotizacion(p_id)` crea la venta (taller o mostrador) con las mismas líneas y totales; la cotización queda `convertida` y enlazada a la venta.
- **Test:** los totales de la venta son iguales a los de la cotización.
- **Depende de:** PT-03.3
- **Hecho cuando:** una cotización de mostrador aprobada se convierte en venta con un clic.

### PT-03.6 🟨 PDF profesional

- **Interfaz:** `src/lib/sistema/cotizacion-pdf.ts` con pdf-lib, en el estilo de `actas-pdf.ts`: logo, número y versión, cliente, vehículo, líneas, descuentos, subtotal, IGV, total, vigencia, condiciones, garantía, cuenta bancaria y firma de aceptación. Reemplaza la cotización de `documento/[tipo]/[id]/route.ts`.
- **Depende de:** PT-03.2
- **Hecho cuando:** el PDF se imprime en una hoja A4 y cuadra con la pantalla.

- **Adelanto web:** PDF A4 de cotización registrada con logo, razón social y RUC desde configuración; disponible al existir el registro, con enlaces de impresión/descarga. El histórico se representa como presupuesto global (sin inventar desglose, versión o vigencia). Editor de líneas genera PDF rotulado de prueba sin persistencia. Pendiente numeración, versiones, condiciones oficiales, datos de banco y conexión al esquema nuevo.

### PT-03.7 🟨 Seguimiento en el dashboard

- **Base:** tasa de aprobación (aprobadas / enviadas), tiempo promedio de respuesta y cotizaciones por vencer, por mes y por vendedor.
- **Interfaz:** tarjeta en el dashboard y columna en la exportación.
- **Depende de:** PT-03.2
- **Hecho cuando:** el dashboard muestra la tasa de aprobación del mes.

## Cierre del adelanto web

Simulador local integrado al editor: versiones congeladas, envío simulado, aprobación con medio y nombre, rechazo con motivo, vencimiento, renovación y conversión de prueba preservando totales. Indicadores únicamente de la sesión, no del negocio. No envía mensajes, no crea ventas, no vincula visitas reales ni modifica stock. No se marca ninguna parte como lista: quedan SQL PT-03.1/2/5/7, integración real de visita, catálogo persistido, PDF oficial del esquema nuevo, XML futuro y revisión autenticada.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-03-cotizaciones-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).
