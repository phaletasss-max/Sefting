# Estándar funcional del ERP Sefting

Fecha: 2026-12-04 (ampliado el mismo día con el pedido completo de ERP de taller) · Complementa: [PLAN_ERP.md](PLAN_ERP.md) (avance) y [REFERENCIA_SISTEMA_ANTERIOR.md](REFERENCIA_SISTEMA_ANTERIOR.md) (lo que tenía el sistema anterior, solo como referencia)

Este documento fija **qué significa que el ERP esté al 100 %**. Un módulo solo cuenta como terminado cuando cumple todos sus criterios, y cada criterio se puede comprobar. Al final están los **paquetes de trabajo (PT)** en el orden en que conviene hacerlos.

## 1. Definición de terminado (vale para todos los módulos)

Una función está **terminada** cuando cumple los diez puntos:

| # | Criterio | Cómo se comprueba |
|---|---|---|
| 1 | **Flujo completo desde la interfaz.** Se registra, consulta, corrige y anula sin tocar la base de datos ni pedir ayuda técnica. | Prueba manual de punta a punta con un usuario de cada rol. |
| 2 | **Reglas en la base.** Los montos, saldos, estados y validaciones se calculan y controlan en funciones `security definer` de Supabase, no solo en el navegador. | Test PGlite que intenta saltarse la regla y falla con un mensaje claro. |
| 3 | **Nada se borra.** Lo registrado se anula o se revierte con un movimiento contrario, con motivo, usuario y fecha. | La tabla no tiene permiso `delete`; existe la función de anulación. |
| 4 | **Auditoría.** Cada alta, cambio y anulación queda en `auditoria` con usuario, fecha, valores anterior y nuevo. | Consulta en Seguridad → Auditoría. |
| 5 | **Permisos.** Cada acción sensible (anular, aprobar, ajustar stock, reabrir caja) se limita por rol y, cuando corresponde, exige aprobación. | Test con un rol sin permiso que recibe «Acceso denegado». |
| 6 | **Documento imprimible.** Todo lo que se entrega o se firma tiene PDF A4 con logo, datos de la empresa, numeración y espacio de firma. | Abrir el PDF desde el registro e imprimirlo. |
| 7 | **Listados útiles.** Búsqueda, filtros por fecha, estado y responsable, paginación y exportación a Excel. | Listado con 1 000 registros carga en menos de 2 s. |
| 8 | **Mensajes claros.** Los errores dicen qué corregir, y el formulario conserva lo escrito. | Enviar el formulario con un dato inválido. |
| 9 | **Pruebas y build.** Test PGlite del flujo, `tsc`, `eslint` y `next build` sin errores. | `node --experimental-strip-types --test scripts/*.test.ts`. |
| 10 | **En producción.** La migración está aplicada y `diagnostico_erp` la reporta. El código está promovido en sefting.vercel.app. | `supabase/diagnostico-migraciones.sql` sin pendientes. |

## 2. Estándar de cotizaciones

### Situación actual

Hay **una cotización por visita de taller**: un texto con un subtotal (el IGV se calcula solo). Se puede corregir, rechazar o convertir en venta, y tiene PDF simple. No tiene líneas, numeración, vigencia ni estados, y no existen cotizaciones de mostrador.

### Lo que debe tener

1. **Numeración correlativa** propia (`COT-000001`), independiente de las series de SUNAT.
2. **Origen.** Taller (visita y vehículo) o mostrador (solo cliente). El cliente puede ser «Clientes varios» con nombre libre.
3. **Líneas.** Producto o servicio del catálogo, o línea libre. Cada una lleva cantidad, unidad, precio unitario con IGV, descuento y afectación (gravado o exonerado). La base calcula subtotal, IGV y total, nunca el navegador.
4. **Vigencia.** Fecha de vencimiento (7 días por defecto, configurable). Una cotización vencida no se puede aprobar sin renovarla.
5. **Estados:**

   | Estado | Qué significa | Siguiente |
   |---|---|---|
   | Borrador | Se está armando; se edita libremente | Enviada |
   | Enviada | El cliente la tiene; si se cambia, nace una **versión nueva** y la anterior queda de consulta | Aprobada, Rechazada o Vencida |
   | Aprobada | Registra quién aprobó, cuándo y por qué medio (firma, WhatsApp, correo, llamada). Puede **reservar stock** | Convertida |
   | Rechazada | Con motivo obligatorio | — |
   | Vencida | Pasó la fecha sin respuesta (automático) | Se renueva como versión nueva |
   | Convertida | Se generó la venta u orden de trabajo con las mismas líneas | — |

6. **Conversión.** Al aprobar una cotización de taller, sus líneas pasan a la orden de trabajo y a la venta. Al aprobar una de mostrador, pasan a la venta. Lo cotizado y lo vendido siempre se pueden comparar.
7. **PDF profesional.** Logo, número y versión, cliente, vehículo, líneas, totales, vigencia, condiciones (forma de pago, garantía, plazo de entrega), cuenta bancaria y firma de aceptación del cliente.
8. **Envío.** Enlace o PDF para compartir por WhatsApp o correo desde la cotización.
9. **Seguimiento.** Listado por estado, vendedor y fecha, cotizaciones por vencer y tasa de conversión (aprobadas / enviadas) en el dashboard.

## 3. Estándar de inventario

### Situación actual

El stock es el **saldo importado** del sistema anterior (`existencias`) más los ajustes acumulados. Hay stock por almacén, ajuste manual y descuento automático por venta, compra y devolución. No hay transferencias, conteo físico, stock mínimo, reservas ni costo por movimiento.

### Lo que debe tener

1. **Una sola fuente de verdad.** El stock de un producto en un almacén es la **suma de sus movimientos**. El saldo importado entra como un movimiento de *saldo inicial* con fecha y costo, y desde ahí todo es movimiento.
2. **Maestro de producto completo.** Unidad de medida SUNAT (NIU, GLL, KGM…), código, código de barras, costo, precio, **stock mínimo y máximo**, ubicación en almacén y si permite stock negativo (por defecto no).
3. **Almacenes administrables.** Alta, edición y desactivación desde la interfaz, cada uno con sede y responsable.
4. **Movimientos tipificados** con los códigos de la Tabla 12 de SUNAT (tipo de operación), para que el kardex sirva al contador:

   | Código | Operación | Lo genera |
   |---|---|---|
   | 16 | Saldo inicial | Migración o apertura de almacén |
   | 02 | Compra | Recepción de compra |
   | 01 | Venta | Venta de mostrador o taller |
   | 05 | Devolución recibida | Devolución de cliente o nota de crédito |
   | 06 | Devolución entregada | Devolución a proveedor |
   | 11 | Transferencia entre almacenes | Envío y recepción |
   | 10 | Salida a producción (consumo en servicio) | Repuesto usado en una orden de trabajo |
   | 13 | Mermas | Registro con motivo |
   | 28 | Ajuste por diferencia de inventario | Conteo físico aprobado |
   | 99 | Otros | Ajuste manual con motivo (solo admin) |

   *Confirmar los códigos con el contador antes de exportar el registro oficial.*
5. **Transferencias en dos pasos.** El almacén de origen envía (la mercadería queda «en tránsito») y el de destino confirma lo recibido. Las diferencias quedan registradas.
6. **Conteo físico.**
   - Se abre un conteo por almacén o categoría. El sistema guarda el saldo teórico de ese momento.
   - Se cuenta (con lector de código de barras si hay) y el sistema muestra las diferencias valorizadas.
   - Solo el admin aprueba, y el sistema genera los ajustes (código 28).
7. **Reservas.** Una cotización aprobada o una orden de trabajo puede reservar stock. Disponible = físico − reservado.
8. **Alertas.** Productos bajo el mínimo en el dashboard, con sugerencia de compra (máximo − disponible).
9. **Sin stock negativo.** Una venta o salida que deja stock negativo se rechaza, salvo productos marcados como excepción.

## 4. Estándar de kardex

### Situación actual

El kardex lista los movimientos (producto, almacén, variación, tipo y fecha). **No guarda costo ni saldo**, así que no se puede valorizar el inventario, calcular el costo de lo vendido ni la utilidad bruta real.

### Lo que debe tener

1. **Cada movimiento guarda** fecha, tipo (Tabla 12), documento de origen (tipo, serie y número), entrada, salida, **costo unitario**, **costo total**, **saldo en cantidad**, **costo promedio** y **saldo valorizado**.
2. **Método de costeo: promedio ponderado móvil.** Cada entrada recalcula el costo promedio; cada salida sale al costo promedio vigente. El método se fija en la configuración y no se cambia a mitad del ejercicio.
3. **Inmutable y ordenado.** Los movimientos no se editan ni se borran. Un movimiento con fecha anterior recalcula los saldos posteriores del mismo producto y almacén, y el recálculo queda auditado.
4. **Consulta por producto, almacén y periodo**, con saldo inicial del periodo, movimientos y saldo final, en cantidad y en soles.
5. **Exportación a Excel** en el formato del **Registro de Inventario Permanente Valorizado (formato 13.1)** y en **unidades físicas (formato 12.1)**. Llevar uno u otro registro es obligatorio según los ingresos anuales de la empresa (Reglamento de la Ley del Impuesto a la Renta); el contador confirma cuál corresponde.
6. **Costo de ventas.** Cada venta guarda el costo de lo que salió. El dashboard y los resultados mensuales muestran utilidad bruta = ventas − costo de ventas.
7. **Cuadre.** El saldo valorizado de todos los almacenes coincide con el reporte de inventario valorizado a la misma fecha. `diagnostico_erp` lo verifica.

## 5. Estándar del resto de módulos (resumen)

| Módulo | Al 100 % cuando… |
|---|---|
| Taller y actas | Visita → acta de ingreso con revisión y firma → cotización → orden de trabajo con repuestos consumidos (código 10) → acta de salida y conformidad firmada. Fotos de daños y firma digital en tablet guardadas en Storage. |
| Ventas | Mostrador y taller con varias formas de pago, ventas suspendidas, devolución parcial, nota de crédito parcial, anulación con permiso, costo de venta registrado. |
| Compras | Orden de compra con aprobación, recepción parcial, devolución a proveedor (código 06), CxP manual, costo que actualiza el kardex. |
| Caja | Apertura y cierre con arqueo por denominación, reapertura con aprobación, cuentas bancarias y depósitos, diferencias explicadas. |
| Clientes | Alta y edición, sin duplicados, fusión de duplicados, saldo y estado de cuenta, historial de vehículos, ventas y cotizaciones. |
| Facturación SUNAT | Proveedor PSE/OSE homologado. Boleta, factura, notas de crédito total y parcial, comunicación de baja. XML y CDR guardados en Storage. |
| Reportes | Cada listado y reporte tiene filtro Demo/RUC, rango de fechas y exportación a Excel. |
| Configuración | Empresa, logo, sedes, almacenes, series, método de costeo y vigencia de cotizaciones, editables desde la interfaz. |
| Seguridad | Permisos por acción (crear, editar, anular, aprobar) asignables por rol, 2FA para administración, auditoría consultable. |
| Crédito y cobranza | Solo si el negocio lo confirma: venta a crédito con cuotas, límite por cliente, cobro, mora. |

## 6. Paquetes de trabajo (PT) para llegar al 100 %

Cada PT tiene su archivo en [docs/pt/](pt/README.md), dividido en partes pequeñas que se validan solas; al terminarlo se renombra a `-listo.md`. Ahí está el orden de trabajo vigente, que da prioridad al núcleo (cotización, caja, bancos, ventas, compras y régimen tributario).

El orden respeta las dependencias: primero el kardex valorizado, porque inventario, compras, ventas y resultados dependen de él. Cada PT termina con su migración aplicada en producción, el diagnóstico actualizado y [PLAN_ERP.md](PLAN_ERP.md) al día.

| PT | Nombre | Contenido | Depende de | Hecho cuando |
|---|---|---|---|---|
| **PT-01** | Kardex valorizado | Movimientos con costo unitario, saldo y costo promedio. Saldo inicial desde `existencias` con el costo del maestro. Compras, ventas y devoluciones registran costo. Consulta por periodo. | — | El kardex de un producto muestra saldo en cantidad y soles que cuadra con el stock. Test de costo promedio con compras a distinto precio. |
| **PT-02** | Maestro de inventario | Unidad SUNAT, stock mínimo y máximo, ubicación, almacenes administrables, bloqueo de stock negativo, alertas en el dashboard. | PT-01 | Una venta sin stock se rechaza; el dashboard lista lo que está bajo el mínimo. |
| **PT-03** | Cotizaciones con líneas | Numeración, líneas del catálogo, vigencia, estados, versiones, cotización de mostrador, PDF profesional, conversión a venta u orden de trabajo. | PT-02 | Una cotización de mostrador de 3 líneas se aprueba y se convierte en venta con las mismas líneas y totales. |
| **PT-04** | Reservas y consumo en taller | Reserva al aprobar la cotización. Los repuestos de la orden de trabajo salen como consumo (código 10). Disponible = físico − reservado. | PT-03 | Un repuesto reservado no se puede vender en mostrador si no queda disponible. |
| **PT-05** | Transferencias | Envío, tránsito y recepción entre almacenes, con PDF de guía interna. | PT-01 | Lo enviado sale del origen y entra al destino solo al confirmar. |
| **PT-06** | Conteo físico | Apertura, captura (con código de barras), diferencias valorizadas, aprobación y ajuste automático. | PT-01 | Un conteo aprobado deja el stock igual a lo contado, con movimientos código 28. |
| **PT-07** | Costo de ventas y utilidad | Costo por venta, utilidad bruta en dashboard y resultados, exportación de los formatos 12.1 y 13.1. | PT-01 | El dashboard muestra la utilidad bruta del mes y el Excel del 13.1 cuadra con el inventario valorizado. |
| **PT-08** | Compras completas | Orden con aprobación, recepción parcial, devolución a proveedor, CxP manual. | PT-01 | Una devolución a proveedor descuenta stock y reduce la CxP. |
| **PT-09** | Ventas completas | Ventas suspendidas, devolución parcial, nota de crédito parcial. | PT-01 | Devolver 1 de 3 unidades emite una NC parcial y repone 1 unidad al costo de salida. |
| **PT-10** | Caja completa | Arqueo por denominación, reapertura con aprobación, cuentas bancarias y depósitos. | — | El cierre muestra la diferencia entre lo contado y lo esperado, con explicación. |
| **PT-11** | Configuración | Pantallas de empresa, logo, sedes, almacenes, series, método de costeo y vigencia de cotizaciones. | PT-02 | Cambiar el logo se refleja en todos los PDF sin tocar código. |
| **PT-12** | Permisos por acción | Matriz rol × acción editable; aprobación para anular, ajustar stock y reabrir caja. | PT-11 | Un vendedor sin permiso no puede anular, y su intento queda en la auditoría. |
| **PT-13** | Demo/RUC y Excel en todo | Filtro Demo/RUC y exportación a Excel en ventas, compras, inventario, kardex, cotizaciones y reportes. | PT-07 | Cada listado tiene su botón «Exportar a Excel». |
| **PT-14** | SUNAT en producción | Homologar el proveedor, NC parcial, comunicación de baja, XML y CDR en Storage. | PT-09 | Una factura real queda aceptada y su CDR se descarga desde el sistema. |
| **PT-15** | Clientes completos | Fusión de duplicados, saldo y estado de cuenta. | — | Fusionar dos clientes junta sus vehículos y ventas. |
| **PT-16** | Actas con evidencia | Fotos de daños y firma en pantalla táctil, guardadas en Storage e impresas en el acta. | — | El acta impresa muestra las fotos y las firmas. |
| **PT-17** | Mantenimientos con aviso | Recordatorio por WhatsApp o correo según fecha o kilometraje. | — | El cliente recibe el aviso del mantenimiento programado. |
| **PT-18** | Operación | Rama de producción fija en Vercel, respaldo diario verificado, monitoreo de errores, manual de usuario por rol. | — | Un push a la rama de producción publica solo; existe una restauración de prueba. |
| **PT-19** | Crédito y cobranza | Solo si el negocio lo confirma. | PT-09 | Venta a crédito con cuotas, cobro y mora. |

### Paquetes agregados por el pedido completo de ERP de taller

El 2026-12-04 se comparó el sistema con un pedido de ERP de taller completo (recepción con fotos y firma, OT con tareas y cronómetro, portal del cliente, WhatsApp, etc.). Cumplía cerca del **55 %**. Lo que no estaba en los PT anteriores queda así:

| PT | Nombre | Contenido | Depende de | Hecho cuando |
|---|---|---|---|---|
| **PT-20** | ✅ Entrega con saldo resuelto | Un vehículo con trabajo cobrable solo se entrega con la venta pagada, o con autorización del administrador (motivo, saldo, quién y cuándo). Retiros sin trabajo y trabajos sin costo no se bloquean. Migración `20261203002300_entrega_con_saldo` | — | **Hecho el 2026-12-04.** La base rechaza entregar con saldo; la visita muestra lo que falta cobrar y el botón de autorización para el administrador. |
| **PT-21** | Orden de trabajo completa | Número correlativo `OT-000001` desde el ingreso; estados Pendiente, En diagnóstico, Esperando aprobación, Esperando repuestos, En reparación, Control de calidad, Terminado, Entregado y Cancelado; bahía o ubicación; fecha prometida; varios mecánicos; línea de tiempo | PT-03 | La OT nace con el ingreso y su línea de tiempo muestra cada cambio con usuario y hora. |
| **PT-22** | Tareas y productividad | Tareas por OT con tiempo estándar del catálogo, cronómetro por mecánico (iniciar, pausar, terminar), reporte de horas reales contra estimadas | PT-21 | El reporte de productividad muestra horas reales y estimadas por mecánico y por mes. |
| **PT-23** | Control de calidad y repuestos reemplazados | Checklist de calidad editable antes de pasar a Terminado; registro de las piezas retiradas y si el cliente se las lleva | PT-21 | Una OT no pasa a Terminado sin su checklist; el acta de salida lista las piezas retiradas. |
| **PT-24** | Cotización adicional y aprobación en línea | Cotización adicional durante el trabajo (la aprobada no se edita); enlace público con token para que el cliente vea y apruebe o rechace; aprobación parcial por línea | PT-03 | El cliente aprueba desde su celular y la OT recibe solo las líneas aprobadas. |
| **PT-25** | Portal del cliente | Enlace único por orden con estado, fotos autorizadas, cotización y avance; sin acceso al resto del sistema | PT-16, PT-24 | El enlace muestra el estado actual y deja de funcionar al vencer. |
| **PT-26** | WhatsApp y correo | Plantillas (vehículo recibido, cotización lista, avance, listo para recoger, recordatorio de mantenimiento) con enlace al portal; primero con enlace `wa.me`, luego con la API si se contrata | PT-25 | Desde la visita se envía cada mensaje con un clic y queda registrado. |
| **PT-27** | Vehículo y cliente completos | Versión, motor, combustible, transmisión, varios propietarios; alertas de SOAT y revisión técnica; cliente con WhatsApp, correo, dirección, notas internas y etiquetas (frecuente, flota, moroso) | — | La ficha del vehículo avisa del SOAT por vencer y el cliente muestra sus etiquetas. |
| **PT-28** | Cobros completos | Adelantos antes de comprar repuestos, venta a crédito con cuentas por cobrar y antigüedad de deuda, USD con tipo de cambio | PT-09 | Un adelanto se descuenta del cobro final y el reporte de CxC muestra la deuda por antigüedad. |
| **PT-29** | Descuentos con autorización | Descuentos por línea y globales; sobre un porcentaje configurable piden aprobación del administrador | PT-03, PT-12 | Un descuento mayor al tope queda pendiente hasta que el administrador lo aprueba. |
| **PT-30** | App en el celular del mecánico | Instalable (PWA), con la lista de sus OT, cronómetro y fotos; guarda sin conexión y sincroniza después | PT-22, PT-16 | El mecánico registra un avance sin señal y aparece al reconectarse. |
| **PT-31** | Rol de almacén | Rol con acceso a inventario, compras y proveedores, sin caja ni ventas | PT-12 | Un usuario de almacén recibe una compra pero no ve la caja. |
| **PT-32** | Régimen tributario en todo el ERP | Historial del régimen, parámetros por año (UIT y topes confirmados por el contador), comprobantes permitidos según el régimen, alertas de tope, Registro de Ventas y de Compras, obligaciones del régimen | — | Con Nuevo RUS no se puede emitir una factura, y el dashboard avisa al acercarse al tope del régimen. |

**Orden vigente:** el de [docs/pt/README.md](pt/README.md), que empieza por el núcleo (PT-03, PT-10, PT-28, PT-09, PT-08 y PT-32). Ruta técnica del inventario: PT-01 → PT-02 → PT-03 → PT-04 → PT-07. Con esos cinco, cotizaciones, inventario y kardex quedan al estándar. Para la experiencia del taller, la ruta siguiente es PT-21 → PT-22 → PT-24 → PT-25 → PT-26. Los demás pueden avanzar en paralelo.

**Auditoría del 2026-12-24:** lo que este estándar pide y ningún paquete cubría está en PT-39 a PT-46 (correcciones, permisos y auditoría, citas, garantías, imágenes, casos tributarios, cumplimiento y aceptación en navegador). Ver [docs/pt/README.md](pt/README.md).

## 7. Revisiones periódicas

Cada cierre de mes se revisa:

- `diagnostico_erp` sin alertas, y el inventario valorizado cuadra con el kardex (desde PT-01).
- Comprobantes pendientes o rechazados por SUNAT resueltos.
- Cajas cerradas con diferencias explicadas.
- Ajustes de stock y anulaciones del mes, con su motivo y quién los aprobó.
