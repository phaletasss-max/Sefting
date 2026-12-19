# PT-09 · Ventas completas

|           |                                                                      |
| --------- | -------------------------------------------------------------------- |
| Estado    | 🟨 adelanto web                                                      |
| Prioridad | Fase 1 · Núcleo: cotización, caja, bancos, ventas, compras y régimen |
| Zona      | Zona 2 · Comercial                                                   |
| Partes    | 4                                                                    |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

Módulos: cotizaciones, ventas, descuentos y clientes. Estándar: [ESTANDAR_ERP.md § 2](../ESTANDAR_ERP.md#2-estándar-de-cotizaciones).

Código actual de la zona:

- Base: `cotizaciones` (en `20261202040630_0_taller.sql`: una por visita, `descripcion` y `subtotal`, IGV calculado), `20261203000400_ventas_taller.sql`, `20261203000800_ventas_mostrador.sql`, `20261203001100_devoluciones_mostrador.sql`, `20261203001900_correccion_registros.sql` (`editar_cotizacion`, anulación de ventas, `actualizar_cliente`), `20261203002000_notas_credito.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/cotizaciones/`, `ventas/` (`nueva`, `mostrador`, `[id]`, `[id]/devolucion`, `[id]/pdf`), `clientes/`, y la visita en `taller/visita/[id]/`.
- Lógica compartida: `src/lib/sistema/ventas.ts`, `src/lib/sistema/documentos-venta/`.
- Tests: `scripts/ventas-taller.test.ts`, `ventas-mostrador.test.ts`, `correccion-registros.test.ts`, `documentos-venta.test.ts`.

## Partes

### PT-09.1 ✅ Ventas suspendidas

- **Base:** guardar una venta de mostrador sin cobrar ni mover stock, y retomarla después (solo quien la creó o admin).
- **Interfaz:** botón «Suspender» y lista de suspendidas en `ventas/mostrador`.
- **Depende de:** —
- **Hecho cuando:** una venta suspendida se retoma y se cobra.

- **Hecho:** migración `20261207040600_ventas_suspendidas` (cabecera y líneas versionadas con RLS propietario/admin, `suspender_venta_erp`, `retomar_venta_suspendida`, `anular_venta_suspendida`, `listar_ventas_suspendidas_erp` y disparador que la marca convertida al registrar la venta con su mismo id; sin stock ni caja hasta confirmar). El formulario de mostrador guarda en la base y retoma con precio y stock actuales; se quitó la simulación en sessionStorage. Test `scripts/ventas-suspendidas-erp.test.ts`. Sin caducidad automática: decisión del negocio pendiente.

### PT-09.2 🟨 Devolución parcial

- **Base:** devolver parte de las unidades de una venta (taller o mostrador), reponer stock al costo de salida y ajustar el saldo y los cobros.
- **Test:** devolver 1 de 3 unidades.
- **Depende de:** PT-01.3
- **Hecho cuando:** el stock sube 1 y la venta queda con 2 unidades.
- **Candidato de cálculo:** `src/lib/sistema/devolucion-parcial-venta.ts` opera en céntimos y milésimas, conserva cabeceras originales y reparte base/IGV mediante redondeo acumulado. Rechaza desglose no conciliado, exceso de devolución, duplicados y exceso de cobro anterior. Prioriza reducción de deuda y calcula reembolso solo por lo ya cobrado. Tests `scripts/devolucion-parcial-venta.test.ts`. Pendientes persistencia y RPC transaccional, enlace al movimiento/consumo original y costo de retorno, pago/reembolso por medio, CxC y reportes, bloqueo de anulación total y NC parcial. El cálculo no autoriza escritura ni modifica stock.

### PT-09.3 🟨 Nota de crédito parcial

- **Base:** la devolución parcial de una venta con comprobante aceptado emite una NC parcial (tipo 07 o 06 según el proveedor) por el importe devuelto.
- **Depende de:** PT-09.2, PT-14.1
- **Hecho cuando:** el proveedor acepta la NC parcial en el ambiente de pruebas.
- **Código (2026-12-18):** migración `20261218130000_nota_credito_parcial` (aplicada en producción el 2026-12-19): tabla `notas_credito_parciales_erp` (una NC vigente por propuesta, serie de notas y correlativo compartido con las NC totales), `preparar_nota_credito_parcial`, `datos_nota_credito_parcial_erp`, `iniciar_envio_nota_credito_parcial` y `registrar_respuesta_nota_credito_parcial` (solo clave de servicio). La ejecución de la devolución exige la NC parcial aceptada de esa propuesta; con NC parciales vigentes no se admite NC total ni baja. Pantalla en la devolución parcial de la venta: «Preparar nota de crédito parcial», «Enviar nota a SUNAT» y «Consultar estado de la nota»; el documento se arma con `prepararPayloadNcParcial` y se concilia antes de marcar el envío. La consulta automática también la sigue. Test `scripts/nota-credito-parcial.test.ts` con el flujo completo en modo simulado. Falta: aplicar la migración, homologar el tipo 07 con el proveedor y la prueba en su ambiente de pruebas.

### PT-09.4 🟨 Condición de pago: contado o crédito

- **Base:** el negocio vende al contado, pero pidió poder elegir crédito por si acaso (2026-12-08). Solo administración fija la condición, antes de reservar el comprobante. Al crédito: solo factura, con saldo pendiente en una cuota con fecha de pago; la factura lleva la forma de pago y la cuota para SUNAT. Entregar con saldo sigue exigiendo la autorización de saldo (PT-20). Límites de crédito, varias cuotas y cobranza siguen en PT-19 ⏸.
- **Interfaz:** sección «Condición de pago» en la venta.
- **Depende de:** —
- **Hecho cuando:** una factura al crédito se reserva con saldo y su envío lleva la cuota; la boleta no se ofrece al crédito.
- **Hecho:** migración `20261207103800_condicion_pago_venta` (columnas `forma_pago` y `credito_vence` con auditoría, `definir_condicion_pago_venta`, y reemplazo de `preparar_cpe_venta` y `documento_venta_erp`). `desde-venta.ts` arma la cuota con el saldo; `pse.ts` envía `condiciones_de_pago`, `fecha_de_vencimiento` y `venta_al_credito` solo en facturas al crédito; el PDF muestra «Crédito» y la cuota también en la nota interna. Test `scripts/condicion-pago-venta.test.ts`; paquete `aplicar-produccion-condicion-pago.sql`. Falta la revisión manual y homologar los campos de crédito con el proveedor (PT-14.1).

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-09-ventas-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).

### Solicitud preliminar persistente

Candidato: formulario y RPC admin/caja para ventas directas de mostrador en PEN, sin adelantos, moneda extranjera, NC ni devolución total previa. Verifica base/IGV, origen de cada salida y cantidades; guarda propuesta inmutable por UUID, operador y snapshot. Historial últimas 100. No ejecuta devolución, no reserva unidades, no reembolsa, no modifica saldo. Antes de habilitar ejecución: revalidar bajo bloqueo, ajustar CxC/cobros/reportes/estado de cuenta/NC, mapear taller y costos. Pendiente CI y recorrido manual.

### Núcleo privado de ejecución

Candidato: `privado.ejecutar_devolucion_parcial_erp` sin permiso de ejecución para roles API. Revalida snapshot bajo bloqueo de venta, primera devolución parcial de mostrador PEN sin CPE, toma costo de movimiento original, registra retiro de efectivo y asignación FIFO a cobros, evita duplicados y bloquea temporalmente anulación, nuevos cobros y CPE posteriores. No habilitado desde UI. Pendientes devoluciones sucesivas, CxC/estado de cuenta/reportes/costo de venta, reembolsos externos/moneda/adelantos y taller. CI y revisión manual pendientes. No promover a producción.

### Conciliación de cuentas por cobrar

Candidato: CxC histórico por corte Lima descuenta la devolución ejecutada, suma el reembolso efectivamente efectuado y conserva el total original. Estado de cuenta registra abono de ajuste y cargo de reembolso separados, con conciliación de saldo actual. Se amplía el esquema TS del estado de cuenta. Núcleo aún privado. Pendientes dashboard, resumen de venta, cobros posteriores, reportes y fiscal; CI y recorrido manual.

### Reportes y resumen de ventas

Candidato: vistas resumen y Demo/RUC preservan total original, muestran neto, saldo y ajuste; dashboard y gerencia atribuyen el neto vigente al periodo original, mientras indicadores de ventas registran ajustes por fecha de ejecución. Cobros brutos y reembolso parcial se separan. Vista de ajustes sin costos para admin/vendedor/caja. Pendientes costos/margen, cobros posteriores, exportaciones históricas/fiscales y UI de ejecución, CI. Núcleo sigue privado.

### Cobros posteriores y utilidad

Candidato: cobro directo PEN después de la primera devolución parcial, validación de saldo ajustado bajo bloqueo de venta, guardia de inserción común (no adelantos ni USD), idempotencia del cobro conservada. Margen usa base neta y resta solo costo de reposición física registrada en kardex, nunca costo de unidades no recibidas. Visibilidad de costos solo admin. Propuestas sucesivas bloqueadas explícitamente. Pendientes pruebas CI, exportaciones, habilitación operativa y tratamiento fiscal/otros medios/taller. El núcleo de ejecución sigue privado.

### Bloque integrado comercial-financiero

Candidato: confirmación admin con interruptor privado deshabilitado por defecto, historial de ejecución, protección de devolución total, exportación neta y pantalla administrativa de revisión. Preparación offline de payload de NC parcial (tipo 07, sin envío ni correlativo) como base de PT-09.3. Pendiente homologación y alcance taller/devoluciones sucesivas/otros medios; CI y aceptación manual. No habilitar en producción sin aprobación del montaje.

### Devoluciones sucesivas

Candidato: acumula cantidades, base, IGV y reembolsos por venta/línea/cobro. Una nueva propuesta toma el contexto vigente; las anteriores quedan obsoletas al cambiar la venta. Dashboard, costos, CxC y cobros concilian sin duplicar cabeceras. No permite dejar el documento con importe cero mediante este flujo; el cierre total después de parciales, taller y reembolsos no efectivo quedan pendientes. Interruptor sigue apagado. CI y recorrido manual pendientes.

### Refuerzo del borrador fiscal (2026-12-10)

PT-09.3: la preparación offline exige acumulados explícitos por línea de notas anteriores, concilia cabeceras y referencia original, valida series, correlativos y fechas y usa el mismo redondeo entero acumulado de devoluciones sucesivas. No reserva ni emite una NC, no admite el cierre total ni líneas no gravadas; la futura integración debe obtener los acumulados de la base bajo bloqueo y homologar el proveedor. Pruebas de regresión añadidas; pendiente CI. No se cierra PT-09.3 ni se habilita PT-09.2.

### Estado verificable de propuestas (2026-12-10)

La migración `20261210164500_estado_propuestas_devolucion` contrasta el snapshot de cada propuesta con la venta vigente, informa bloqueos por cambios de cobro, devolución anterior, CPE o reembolso no efectivo, y mantiene visible el historial cuando la venta ya no es elegible. La interfaz no ofrece confirmación si existe bloqueo; la ejecución conserva sus controles transaccionales. Sin habilitar reembolsos externos ni fiscalización. CI y aceptación pendientes.

### Cierre acumulado de unidades (candidato 2026-12-11)

Se permite llegar a cero únicamente con devolución parcial previa, sin CPE y agotando todas las cantidades restantes; la devolución total inicial sigue en su flujo. Se mantienen bloqueo de venta, revisión de snapshot, reposición vinculada a salida, idempotencia y devolución monetaria solo en efectivo con turno abierto. La cabecera original permanece intacta, no se anula ni se emite NC; interfaz muestra cierre acumulado y oculta formulario si no quedan unidades. Prueba de saldo, stock, costo, no cobro posterior, rechazo de reembolso no efectivo y propuestas obsoletas. Pendiente CI, revisión contable y homologación, no habilitado en producción. PT-09.2 sigue parcial para taller/otros medios/adelantos/USD.

### Trazabilidad de devoluciones del taller (candidato)

RPC de solo lectura admin vincula las líneas de cierre consolidado con los consumos netos de OT por producto único, verifica origen físico, cantidades previamente devueltas y movimientos de retorno, excluye duplicidad de origen comercial y no expone costo. Servicios sin reposición. Ventas antiguas sin asignación explícita requieren revisión manual. No se cambian consumos cerrados ni se ejecutan devoluciones; falta transacción comercial de retorno, valoración sin doble recuperación, conciliación fiscal y decisión contable. Prueba integrada con consumo 3, retorno previo 1, venta 2. Pendiente CI.

### Primer ajuste comercial de taller entregado (candidato)

Amplía el núcleo a cierres consolidados PEN entregados, sin CPE/NC, adelantos ni cobros no efectivos, un origen neto por repuesto, primer ajuste únicamente. Servicio no permite reposición. Retorno comercial con movimiento devolución (05) referenciado a venta y origen consumo (10); no se altera consumo histórico ni acta; la vista de costo recuperado descuenta el retorno una sola vez. Se exige interruptor independiente `taller_habilitado=false` por defecto además del general. Confirmar codificación de kardex con contador, revisar redondeos y homologación antes de activar. Prueba de retorno, reembolso, costo, saldo, acta histórica e idempotencia. Pendiente CI. No cubre múltiples orígenes, sucesivas del taller, moneda extranjera, reembolsos no efectivos ni fiscal.

### Devoluciones sucesivas de taller (candidato 2026-12-11)

Conserva las condiciones de venta entregada consolidada PEN, sin CPE/NC, adelantos ni medios no efectivos, origen neto único y doble interruptor deshabilitado por defecto. Valida devoluciones comerciales anteriores contra el movimiento de origen y la línea, cantidades y redondeo acumulados, reembolso neto y límite de recuperación del costo. Permite cierre acumulado a cero solo después de ajustes previos y agotar las líneas. No modifica consumo ni acta. Prueba: dos retornos de repuesto y servicio sin stock, rechazo de propuesta obsoleta, duplicado y exceso, reembolso acumulado S/165.20. Pendiente CI y aceptación contable; múltiples orígenes y fiscal siguen pendientes.

### Selección de múltiples orígenes de consumo (candidato)

Por línea de repuesto, el contexto enumera movimientos de consumo netos conciliados y disponibilidad comercial descontando todos los ajustes previos, incluso sin retorno físico. Si existen varios orígenes se exige elegir el movimiento exacto, no FIFO inferido. Una línea/origen por propuesta; distintos orígenes requieren propuestas sucesivas. SQL revalida bajo bloqueo, mantiene costo original y límite de recuperación; no altera OT/acta. Tests parametrizados origen único y múltiple, rechazo de origen ajeno, omitido y agotado. Pendiente CI y aprobación contable, no habilita interruptores, no admite CPE, adelantos, USD ni medios no efectivos.

### Reembolso bancario de mostrador (candidato)

Registro de reembolso externo confirmado, no envío de dinero. Solo venta directa PEN sin CPE/NC/adelanto con un cobro electrónico (transferencia, tarjeta, Yape, Plin) y un ingreso bancario íntegro vinculado, cuenta activa original. Interruptor independiente banco_habilitado=false y general; referencia externa obligatoria, verificación de duplicados por cuenta, idempotencia y egreso bancario vinculado al ingreso y devolución. No retiro de efectivo. Impide anular ambos movimientos por ruta genérica. No admite pagos mixtos, cobros electrónicos múltiples, taller, FX ni proveedor fiscal. Prueba de dos reembolsos y rollback/repetición. Pendiente CI y aprobación contable, conciliación con extracto real y revisión de referencias según proveedor. No activar en producción.

Corrección del candidato: restauración 48890416748 detectó una expansión accidental de texto al generar el cuerpo PL/pgSQL junto al ancla final de la expresión regular. Se elimina la duplicación del núcleo, se conserva la validación de referencia y se sincroniza el paquete. Pendiente nuevo CI y restauración.

CI 48891455292: la restauración aprobó, pero la prueba de reembolso externo rechazó la cabecera por restricción reembolso_parcial_medio. El INSERT omitía las dos referencias bancarias; se incorporan en la misma transacción. No se debilita la restricción. Pendiente CI.

CI 48892534023: único fallo restante en conciliación del reembolso, el bucle seguía filtrando efectivo. Se selecciona exclusivamente el cobro bancario previamente identificado para egresos electrónicos; efectivo conserva FIFO original. No se elimina la comprobación final de asignación completa. Pendiente revalidación.

## Interruptores en pantalla (2026-12-18)

Las devoluciones parciales, las de ventas de taller y el reembolso por banco se habilitan desde Configuración → **Interruptores operativos** (solo admin, con motivo e historial; apagar el general apaga taller y banco). Migración `20261218100000`, aplicada en producción el 2026-12-19. Siguen sin soporte adelantos, dólares, pagos mixtos y ventas con comprobante aceptado (PT-09.3).
