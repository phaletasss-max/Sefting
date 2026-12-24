# Sefting ERP — SQL pendientes de aplicación

> **Aplicado en producción el 2026-12-19:** diagnóstico 171/171, sin paquetes pendientes. Los 10 últimos van de `20261214190000_vistas_seguras_invocador` a `20261218150000_correo_comprobante`. Estado general en [ESTADO.md](ESTADO.md).

> **Aplicado también el 2026-12-19:** diagnóstico 172/172. `20261219100000_emision_manual_sunat` con [aplicar-produccion-emision-manual.sql](../supabase/aplicar-produccion-emision-manual.sql) (modo manual de SUNAT, General y Declaración). Probado en PGlite: se aplica una vez y rechaza la segunda.

> **Aplicado también el 2026-12-19:** diagnóstico 174/174. `20261220100000_cuentas_por_invitacion` y `20261220110000_facturar_y_buscar` (PT-11.7 y PT-14.6) con [aplicar-produccion-cuentas-y-facturar.sql](../supabase/aplicar-produccion-cuentas-y-facturar.sql). Requiere la anterior. Probado en PGlite: se aplica una vez y rechaza la segunda.

## Cómo dejar la base al día (2026-12-14)

Un solo comando aplica todo en orden, se detiene al primer error y se puede repetir (salta lo ya aplicado):

```powershell
$env:SUPABASE_ACCESS_TOKEN = "sbp_..."   # token personal: supabase.com/dashboard/account/tokens
node scripts/aplicar-sql-pendiente.mjs            # aplica
node scripts/aplicar-sql-pendiente.mjs --revisar  # solo diagnóstico
```

1. [`supabase/reconciliar-linea-abandonada.sql`](../supabase/reconciliar-linea-abandonada.sql) deja `public` y `privado` exactamente como los crean las migraciones de main hasta `20261203002300`. Las 26 tablas y la vista de la línea abandonada pasan **con sus datos** al esquema `archivo_codex` (no expuesto a la API), y cada tabla de main que esa línea alteró queda copiada completa en `archivo_codex.public__<tabla>__previo` antes de quitarle columnas. Devuelve `productos.costo` desde `producto_costos`, restaura `igv`/`total` calculados en `cotizaciones`, la unicidad por visita, el control de estados de `visitas` y la definición exacta de las 74 funciones de main.
2. Los 70 paquetes `aplicar-produccion-*.sql`, en el orden de `scripts/sql-produccion-integracion.test.ts`.

Validado sobre PGlite con una réplica de producción (migraciones de main + las 13 de la línea abandonada tomadas del tag `archivo/codex/erp-integracion`), cuyo catálogo coincide con producción en tablas, columnas, restricciones, índices, vistas, políticas, triggers y permisos de `anon`/`authenticated`. Tras la reconciliación el catálogo es idéntico al de main en `20261203002300`; tras los 70 paquetes, idéntico al de las 161 migraciones de main. Una segunda ejecución se rechaza.

Los paquetes originales documentan validación local; los candidatos posteriores requieren CI y revisión antes de aplicación. No se han aplicado a producción. El responsable de Supabase aplicará el SQL en producción y confirmará el diagnóstico antes de promover la rama.

> **Estado al 2026-12-08.**
>
> - Producción tiene las migraciones hasta `20261203002300`. También tiene 13 migraciones de una línea abandonada (`20261202050000` a `20261202090005`), que hay que reconciliar antes del primer paquete.
> - Ninguno de los 50 paquetes de esta lista está aplicado: son los 5 de la tabla de arriba y los 45 de la cadena de `scripts/sql-produccion-integracion.test.ts`.
> - La rama `feat/erp-montaje-integrado` ya llama funciones de 34 de las 36 migraciones candidatas (`20261207100400` a `20261207103900`). Las otras dos (`101400` y `102400`) son dependencias privadas de las demás. Por eso, para publicar la rama hay que aplicar los 50 paquetes en orden.
> - Las notas «candidato», «no aplicar» o «no aplicado» de las secciones de abajo se escribieron antes de que el código usara esos paquetes. Hoy significan solo «pendiente de aplicación».
> - Los paquetes que traen un interruptor se aplican igual. Son la confirmación de devoluciones parciales y el envío y la conversión consolidada de adicionales. Su interruptor queda apagado por defecto y aplicar el paquete no los activa.

## Inventario de paquetes pendientes

| Orden  | Migración                                        | SQL para producción                                                                                      | Función                                                                                                                                                                   | Estado                  |
| ------ | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| 31     | `20261204000100_actas_danos.sql`                 | [aplicar-produccion-actas-danos.sql](../supabase/aplicar-produccion-actas-danos.sql)                     | Conserva en `actas.revision.danos` una lista de daños por zona, tipo y observación.                                                                                       | Pendiente de aplicación |
| 32     | `20261206000100_cotizaciones_erp.sql`            | [aplicar-produccion-cotizaciones-erp.sql](../supabase/aplicar-produccion-cotizaciones-erp.sql)           | Migra presupuestos históricos y guarda borradores con líneas y totales en SQL.                                                                                            | Pendiente de aplicación |
| 33     | `20261206000200_cotizaciones_estados.sql`        | [aplicar-produccion-cotizaciones-estados.sql](../supabase/aplicar-produccion-cotizaciones-estados.sql)   | Registra estados y versiones de las cotizaciones con líneas.                                                                                                              | Pendiente de aplicación |
| 34     | `20261206000300_cotizaciones_pantalla.sql`       | [aplicar-produccion-cotizaciones-pantalla.sql](../supabase/aplicar-produccion-cotizaciones-pantalla.sql) | Calcula importes en vivo y habilita filtros de vendedor y próximo vencimiento.                                                                                            | Pendiente de aplicación |
| 35     | `20261206000400_cotizacion_visita.sql`           | [aplicar-produccion-cotizacion-visita.sql](../supabase/aplicar-produccion-cotizacion-visita.sql)         | Vincula a la visita la versión con líneas aprobada.                                                                                                                       | Pendiente de aplicación |
| 36-50  | `20261207010000` a `20261207011400`              | [aplicar-produccion-inventario-valorizado.sql](../supabase/aplicar-produccion-inventario-valorizado.sql) | Kardex valorizado, maestro de inventario, transferencias, conteo y costo de ventas.                                                                                       | Pendiente de aplicación |
| 51-61  | `20261207020100` a `20261207021000`              | [aplicar-produccion-ordenes-taller.sql](../supabase/aplicar-produccion-ordenes-taller.sql)               | Órdenes con número y estados, asignación, línea de tiempo, tareas, productividad, calidad y piezas retiradas.                                                             | Pendiente de aplicación |
| 62-70  | `20261207030100` a `20261207030900`              | [aplicar-produccion-evidencias-vehiculos.sql](../supabase/aplicar-produccion-evidencias-vehiculos.sql)   | Fotos y firmas privadas, ficha del vehículo, mantenimiento y avisos. Integra el ingreso con evidencia, la creación de la OT y la asignación desde la cotización aprobada. | Pendiente de aplicación |
| 71-78  | `20261207040100` a `20261207040800`              | [aplicar-produccion-regimen-compras.sql](../supabase/aplicar-produccion-regimen-compras.sql)             | Régimen, registros y obligaciones tributarias, ventas suspendidas, aprobación de compras, CxP manual e historial de costos (PT-32, PT-09.1, PT-08.1 y PT-08.4).           | Pendiente de aplicación |
| 79-83  | `20261207050000` a `20261207050400`              | [aplicar-produccion-configuracion.sql](../supabase/aplicar-produccion-configuracion.sql)                 | Empresa y logo, series y parámetros, puntos del acta y catálogos, vista Demo/RUC de ventas y Excel (PT-11.1, 11.3, 11.4, 13.1 y 13.2).                                    | Pendiente de aplicación |
| 84     | `20261207050500_cancelacion_ot_cotizaciones.sql` | [aplicar-produccion-cancelacion-ot.sql](../supabase/aplicar-produccion-cancelacion-ot.sql)               | Cancela órdenes con cotizaciones por líneas, conserva su historial y habilita el retiro con acta.                                                                         | Pendiente de aplicación |
| 85     | `20261207060000_convertir_cotizacion.sql`        | [aplicar-produccion-convertir-cotizacion.sql](../supabase/aplicar-produccion-convertir-cotizacion.sql)   | Convierte una cotización aprobada (taller o mostrador) a venta con las mismas líneas y totales, enlazando ambos registros (PT-03.5).                                      | Pendiente de aplicación |
| 86-89  | `20261207070000` a `20261207070300`              | [aplicar-produccion-caja-bancos.sql](../supabase/aplicar-produccion-caja-bancos.sql)                     | Arqueo por denominación, reapertura con aprobación, Yape y Plin separados, cuentas bancarias y depósitos (PT-10).                                                         | Pendiente de aplicación |
| 90-95  | `20261207080000` a `20261207080500`              | [aplicar-produccion-cobros.sql](../supabase/aplicar-produccion-cobros.sql)                               | Adelantos, estado de cuenta, cuentas por cobrar, fusión de clientes, cobros en dólares, y Yape y Plin en adelantos (PT-28, PT-15).                                        | Pendiente de aplicación |
| 96-98  | `20261207090000` a `20261207090200`              | [aplicar-produccion-reservas.sql](../supabase/aplicar-produccion-reservas.sql)                           | Reservas al aprobar, consumo de repuestos en la OT y disponible en pantallas (PT-04). Al aplicarse reserva lo de las cotizaciones ya aprobadas.                           | Pendiente de aplicación |
| 99-102 | `20261207100000` a `20261207100300`              | [aplicar-produccion-permisos.sql](../supabase/aplicar-produccion-permisos.sql)                           | Matriz de permisos con historial, intentos denegados, pantalla de permisos y rol de almacén (PT-12, PT-31).                                                               | Pendiente de aplicación |

### 31 — Inspección de daños

- Requiere `20261203002300_entrega_con_saldo` (base anterior de 30 migraciones).
- Añade la función privada `privado.validar_danos_acta(jsonb)` y reemplaza `privado.revision_acta(jsonb)` mediante una migración nueva. No crea tablas ni altera actas históricas.
- Admite hasta 30 daños, 11 zonas, 9 tipos y observaciones de 1 a 300 caracteres. Mantiene los permisos existentes.
- El paquete de producción usa una transacción y rechaza aplicaciones duplicadas o una base sin la migración anterior.
- Validado con PGlite sobre las 30 migraciones anteriores; una primera ejecución funciona y una segunda se rechaza.
- **Riesgo si se publica antes:** la función anterior puede descartar el nuevo campo de daños. No usar la vista previa para registrar vehículos reales mientras falte este SQL.

### 32 — Esquema y guardado de cotizaciones (PT-03.1)

- Requiere `20261204000100_actas_danos`. El paquete se ejecuta en una transacción y registra la versión en el historial de Supabase.
- Migra cada presupuesto global como versión 1 y una línea libre con sus importes originales. Conserva los UUID de cotizaciones y la relación con las ventas existentes. La tabla anterior queda archivada en `privado` y la vista `public.cotizaciones` sirve la lectura de compatibilidad del taller.
- El editor guarda con `crear_borrador_cotizacion_erp`. La base valida los permisos, calcula el importe por línea y registra la auditoría. Aplica el cálculo de IGV del ERP vigente a las líneas gravadas. Las exoneradas conservan su total como subtotal.
- PGlite valida la primera aplicación sobre la base anterior, el rechazo de la segunda y la consulta de las ventas y actas vinculadas.

### 33 — Estados y versiones de cotización (PT-03.2)

- Requiere `20261206000100_cotizaciones_erp`. El paquete registra la versión en el historial de Supabase y rechaza una segunda aplicación.
- El editor guarda cambios, registra envío y respuesta, y crea versiones al editar una enviada o renovar una vencida. Las versiones anteriores se pueden consultar con sus líneas e importes.
- Los estados comerciales se aplican a cotizaciones con líneas. Las visitas con presupuesto global previo conservan el circuito histórico.

### 34 — Pantalla de cotización (PT-03.3)

- Requiere `20261206000200_cotizaciones_estados`. El paquete registra la migración y rechaza una segunda aplicación.
- `previsualizar_cotizacion_erp` devuelve importes por línea y totales generales mediante la misma función de cálculo que el guardado.
- El listado consulta vendedores con cotizaciones y marca los envíos vigentes que vencen hoy o dentro de los próximos tres días en Lima.

### 35 — Cotización desde la visita del taller (PT-03.4)

- Requiere `20261206000300_cotizaciones_pantalla`. El envío y la aprobación avanzan la visita y al aprobar se guarda el identificador de la versión autorizada.
- La orden puede generarse a partir de una aprobación por líneas. La entrega con importe cobrable conserva su validación de venta y cobro.
- La migración reconcilia las aprobaciones por líneas previas cuando hay una única versión autorizada y la visita puede avanzar.

## Procedimiento futuro

1. Revisar esta lista y ejecutar [diagnostico-migraciones.sql](../supabase/diagnostico-migraciones.sql) en SQL Editor.
2. Guardar respaldo de la base y verificar el entorno correcto.
3. Aplicar cada paquete pendiente en orden, sin editar migraciones previas.
4. Repetir diagnóstico y documentar fecha y responsable. Validar en un entorno de pruebas antes de la publicación.
5. Solo tras confirmar las migraciones promover el código correspondiente.

## Evidencias del taller (PT-16)

El paquete 62–70 incorpora Storage privado, metadatos por visita y acta, firma en papel como opción y comparación entre ingreso y salida. Para las actas oficiales, validar la carga y lectura de fotos y firmas en un proyecto Supabase de pruebas antes de publicar. Las vistas laterales usan las zonas de inspección de la migración 31.

**Después del paquete 62-70:** la migración crea el bucket privado `evidencias` (8 MB por archivo, JPEG y PNG). Confirmar en Supabase → Storage que existe y que no es público.

## Cotizaciones PT-03 (siguientes partes)

La conversión a venta, el PDF de cotizaciones con líneas y el seguimiento se completan en PT-03.5 a PT-03.7.

## Caja PT-10.1 (pendiente de diseño SQL)

El cierre vigente guarda contado, esperado y diferencia, no denominaciones ni explicación. El futuro RPC deberá recalcular ambos importes bajo el bloqueo existente, validar cantidades enteras y límites, exigir motivo de diferencia, preservar auditoría e idempotencia y conservar cierres históricos. El conteo auxiliar no sustituye al RPC actual. No se agrega SQL en este bloque.

PT-10.2/4: futura reapertura solo admin con motivo, bloqueo del operador, mismo día Lima y registro histórico del cierre anterior; distinguir Yape/Plin con operación obligatoria sin reclasificar billeteras antiguas. El simulador no modifica RPC ni registra cobros. Sin SQL nuevo.

PT-10.3: laboratorio de cuentas bancarias en PEN. Futuro esquema cuentas y libro de movimientos con apertura, depósito vinculado al turno, transferencia con dos extremos atómicos, referencias de operación, conciliación independiente por cuenta y período, reversión y auditoría. Pendiente diseño SQL; no se registra nada real.

## PT-28.1 Adelantos (pendiente de diseño SQL)

Laboratorio local, sin persistencia. Futuro RPC de adelanto contra cotización aprobada u OT: vincular cliente, cotización/OT, medio, fecha, turno o cuenta bancaria; proteger saldo e idempotencia; aplicar a venta en la misma transacción sin duplicar caja; resolver anulación con devolución auditada o saldo a favor trazable. Distinguir tratamiento tributario de anticipos con contador. No modifica entrega existente. Depende de PT-03.2. Sin migración nueva.

PT-15.2: consulta web del saldo de ventas existente, con PDF; no agrega SQL. Para cierre operativo, RPC de estado de cuenta en una sola instantánea, paginación de movimientos, agregación completa por cliente, integración de anticipos y ajustes fiscales conforme a PT-28. No se restan notas de crédito por segunda vez; anulaciones y devoluciones se reflejan en la vista vigente.

PT-28.2: reporte de solo lectura de ventas pendientes existentes, con límite explícito de 500 ventas. Futuro RPC de agregación consistente por cliente y antigüedad, sin límite de consulta, con ajustes fiscales y adelantos aplicados. No se modifica SQL ni se habilita crédito.

PT-28.3: laboratorio PEN/USD sin persistencia. Futuro SQL: moneda original, importes originales, tipo de cambio y fecha/fuente por documento y cobro, equivalentes PEN, saldo en moneda original, redondeo e idempotencia; validar con contador tratamiento de diferencias y tipo de cambio fiscal. Depende de PT-03.1. No se cambia el esquema en este bloque.

## Integración documental prioritaria (PT-03, PT-20, PT-21, PT-23)

Los paquetes de órdenes, evidencias y cancelación persisten el estado de la OT, el correlativo y la relación con la visita y la cotización autorizada. El seguimiento y la conversión comercial por línea continúan en PT-03.5 a PT-03.7. [Contrato consolidado](CONTRATO_INTEGRACION_TALLER.md)

PT-03.4 / PT-14 vincula la aprobación comercial con la visita y consulta el estado fiscal a partir de `venta_id`. Quedan pendientes la conversión por línea, la homologación y el almacenamiento privado de XML y CDR.

### 79-83 — Configuración, Demo/RUC y exportaciones

- Requiere el paquete 71-78 (`20261207040800_cxp_manual_historial_costos`). Las cinco migraciones se aplican juntas y el paquete rechaza una segunda ejecución.
- Tras aplicarlo, el logo puede subirse desde Configuración → Empresa; si no hay logo en la base, los PDF siguen usando el archivo actual.
- Pasos manuales de operación (PT-18.2 restauración de prueba, PT-18.4 alerta de errores en Vercel, PT-18.5 capturas y `supabase/datos-ejemplo.sql` solo en un proyecto de pruebas): ver `docs/manual/operacion.md`.

### 71-78 — Régimen tributario, ventas suspendidas y compras

- Requiere el paquete 62-70 (`20261207030900_avanzar_visita_orden_existente`). Cada paquete exige el anterior de la tabla y rechaza una segunda ejecución; `scripts/sql-produccion-integracion.test.ts` comprueba la cadena completa y que ninguno corre fuera de orden.
- Ningún tope, UIT ni obligación queda fijo: se cargan como parámetros con fuente y fecha. **El contador debe confirmar** la UIT y los topes del año, desde qué mes rige el régimen migrado, si los topes se miden con o sin IGV y sobre qué ventas, el formato PLE o SIRE, el IGV de compras (hoy estimado), las obligaciones y si una factura emitida antes de pasar a NRUS admite nota de crédito.
- Pendiente del negocio: cuándo caducan las ventas suspendidas. La CxP manual aún no entra en los totales del dashboard.

### 84-85 — Cancelación de OT y conversión de cotización a venta

- 84 requiere el paquete 79-83 (`20261207050400_exportaciones_erp`); 85 requiere el 84 (`20261207050500_cancelacion_ot_cotizaciones`). Ambos rechazan una segunda ejecución.

### 86-102 — Caja y bancos, cobros, reservas y permisos

- Cada paquete exige el anterior de la tabla: 86-89 requiere el 85 (`20261207060000_convertir_cotizacion`), y así hasta 99-102. `scripts/sql-produccion-integracion.test.ts` aplica la cadena completa.
- **Después del paquete 86-89:** cargar en Caja → Bancos las cuentas reales del taller y su saldo inicial.
- **Paquete 96-98:** al aplicarse, las cotizaciones ya aprobadas reservan su stock y el disponible baja de inmediato. Revisar el inventario después de aplicarlo.
- **Paquete 99-102:** los permisos por defecto son los de hoy. Los usuarios con el rol nuevo de almacén se crean después, desde Seguridad.
- **Decisiones del contador:** comprobante de anticipo, tipo de cambio y su fuente, diferencia de cambio, caja en dólares y códigos de consumo 10 y 20 del kardex.

## PT-24.1 — adicionales y conciliación

No se crea SQL ahora. El futuro esquema requiere relación explícita de cada adicional con OT, visita y cotización principal; preservar versiones y autorización por línea; enlazar ejecución y consumo por ID de línea, cantidad, unidad y motivo de diferimiento; no inferir autorización por coincidencia de descripción. RPC transaccionales para crear/enviar/responder adicional y pasar la OT a espera de aprobación, reservar únicamente líneas aprobadas, consolidar venta con las cantidades efectivamente ejecutadas y evitar doble descuento de stock; prohibir conversión si existen decisiones pendientes, verificar descuentos y redondeo parcial con el negocio. Anulación/reintento idempotente y auditoría, RLS, roles, no exposición de costos. La conciliación de lectura actual no modifica datos ni sustituye las validaciones de BD.

PT-24.1: contrato TypeScript en alcance-venta.ts para revisión de líneas completas. Al integrar SQL, obtener bajo bloqueo todas las cotizaciones principales/adicionales vigentes de la OT (no aceptar subconjunto del cliente), verificar estado/versión/parentesco, decisiones y evidencia por línea, impedir pendientes o adicionales enviados sin resolver, recalcular con importes de BD, conservar IDs de origen, impedir reintentos duplicados y validar stock, caja, CPE y calidad. La vista actual no guarda decisiones; no conectar su cálculo al RPC de conversión antiguo. Cantidades parciales necesitan desglose autorizado y política de descuentos/IGV; no inferir importes.

PT-06.3: el RPC registrar_conteo_erp acumula lecturas sin clave de solicitud. La interfaz no reintenta una respuesta incierta; para garantía exactamente-una-vez entre sesiones y redes, integrar idempotencia por UUID y auditoría de lectura en la fase SQL. Probar lector físico y errores de conexión en entorno de pruebas.

### PT-06.3 — RPC idempotente (candidato, no aplicar)

- Paquete `aplicar-produccion-lecturas-conteo.sql`, posterior a permisos y rol de almacén. El nuevo RPC conserva la respuesta por UUID de solicitud, operador y datos; el reintento idéntico no suma de nuevo. No cambia el stock por sí mismo ni expone el comprobante privado.
- Cliente integrado en rama candidata: UUID y datos conservados en sessionStorage de la pestaña. Pendiente CI, prueba física autenticada y revisión del entorno. El RPC anterior sigue disponible por compatibilidad; no garantiza idempotencia. No se incrementan las partes cerradas.

### PT-11.2 — Configuración de ubicaciones (candidato)

Paquete `aplicar-produccion-configuracion-ubicaciones.sql`, después de lecturas de conteo. Agrega RPC de sedes y bahías, bloqueo de desactivación en uso y validación de asignaciones a sedes activas. No aplica cambios en producción. Pendientes CI y prueba autenticada.

### PT-13.3 — Reportes de ventas gerenciales (candidato)

Paquete `aplicar-produccion-reportes-ventas-gerencia.sql`, posterior a configuración de ubicaciones. RPC exclusivamente para administración, consulta mensual Demo/RUC y exportaciones de los mismos grupos. No se ha aplicado. Pendientes CI, recorrido autenticado y el resto de reportes del pedido.

### PT-13.3 — Reportes financieros

Paquete `aplicar-produccion-reportes-cxp.sql`, posterior a reportes de ventas. Consolida CxP de compras y manuales en lectura, admin/caja; no aplicado. CxC PDF reutiliza el RPC vigente.

### PT-13.3 — Inventario gerencial

Paquete `aplicar-produccion-reportes-inventario-gerencia.sql`, después de reportes CxP. Solo lectura, admin, rotación y disponible real. No aplicado.

### PT-13.3 — Ventas por responsable

Paquete `aplicar-produccion-reportes-ventas-mecanicos.sql`, posterior a inventario gerencial. Solo lectura, admin. No aplicado.

### PT-08.2 — Recepción parcial de compras (backend candidato)

Paquete `aplicar-produccion-recepcion-parcial-compras.sql`, posterior a reportes de ventas por mecánico en la rama consolidada. No aplicar: falta UI, CI y confirmar tratamiento contable de recepciones parciales.

### PT-08.3 — Devolución a proveedor (candidato)

Paquete `aplicar-produccion-devoluciones-proveedor.sql`, posterior a recepción parcial. Registra crédito comercial, salida 06 y diferencia de valoración, protege pagos posteriores y conserva pagos históricos. No aplicar hasta conciliar CI, interfaz, reportes y política contable/fiscal.

### PT-08.3 — Conciliación CxP/dashboard

Paquete `aplicar-produccion-conciliacion-cxp-dashboard.sql`, posterior a devoluciones de proveedor. Mantiene compras históricas brutas, separa créditos y deuda actual sin compensar. No aplicado.

## Orden de montaje consolidado (candidatos posteriores al paquete de permisos)

| Versión        | Paquete                                                                                         | Validación         |
| -------------- | ----------------------------------------------------------------------------------------------- | ------------------ |
| 20261207100400 | [lecturas-conteo](../supabase/aplicar-produccion-lecturas-conteo.sql)                           | CI previa aprobada |
| 20261207100500 | [configuracion-ubicaciones](../supabase/aplicar-produccion-configuracion-ubicaciones.sql)       | CI previa aprobada |
| 20261207100600 | [reportes-ventas-gerencia](../supabase/aplicar-produccion-reportes-ventas-gerencia.sql)         | CI previa aprobada |
| 20261207100700 | [reportes-cxp](../supabase/aplicar-produccion-reportes-cxp.sql)                                 | CI previa aprobada |
| 20261207100800 | [reportes-inventario-gerencia](../supabase/aplicar-produccion-reportes-inventario-gerencia.sql) | Pendiente          |
| 20261207100900 | [reportes-ventas-mecanicos](../supabase/aplicar-produccion-reportes-ventas-mecanicos.sql)       | Pendiente          |
| 20261207101000 | [recepcion-parcial-compras](../supabase/aplicar-produccion-recepcion-parcial-compras.sql)       | Pendiente          |
| 20261207101100 | [devoluciones-proveedor](../supabase/aplicar-produccion-devoluciones-proveedor.sql)             | Pendiente          |
| 20261207101200 | [conciliacion-cxp-dashboard](../supabase/aplicar-produccion-conciliacion-cxp-dashboard.sql)     | Pendiente          |

La validación previa corresponde a los commits originales, no certifica el conjunto consolidado. No aplicar paquetes candidatos sin superar las pruebas sobre una copia y validar los criterios contables.

### PT-09.2 — Solicitud preliminar de devolución parcial

Paquete `aplicar-produccion-solicitudes-devolucion-parcial.sql`, después de conciliación CxP/dashboard (20261207101200). Añade propuestas privadas y RPC de preparación. No ejecuta devoluciones ni toca saldos. Pendiente CI.

### PT-09.2 — Núcleo privado de ejecución

Paquete `aplicar-produccion-nucleo-devolucion-parcial.sql`, después de solicitudes preliminares. Sin GRANT a roles API, no ejecuta devoluciones durante la migración. Guardias temporales hasta integrar saldos, CxC, reportes y fiscal. No aplicado; pendiente CI.

### PT-09.2 — Conciliación CxC y estado de cuenta

Paquete `aplicar-produccion-devolucion-parcial-cxc.sql`, después del núcleo privado de devolución parcial. Ajusta consultas, no registra devoluciones durante la migración. Pendiente CI.

### PT-09.2 — Reportes de devolución parcial

Paquete `aplicar-produccion-devolucion-parcial-reportes.sql`, después de CxC de devolución parcial. Vistas netas e indicadores gerenciales, sin activar ejecución. Pendiente CI.

### PT-09.2 — Cobros posteriores y costos

Paquete `aplicar-produccion-devolucion-parcial-cobros-costos.sql`, posterior a reportes de devolución parcial. Ajusta cobros y margen; no habilita ejecución ni modifica documentos originales. Pendiente CI.

### Fase A — Confirmación de devoluciones parciales

Paquete `aplicar-produccion-fase-comercial-devoluciones.sql`, después de cobros/costos. Interruptor de ejecución deshabilitado por defecto. No activar sin pruebas y aprobación del responsable. No aplicado.

### PT-09.2 — Devoluciones parciales sucesivas

Paquete `aplicar-produccion-devoluciones-parciales-sucesivas.sql` después de confirmación de devoluciones. Acumulación por venta/línea/cobro, mantiene ejecución deshabilitada. Pendiente CI; no aplicado.

### PT-29 — Descuentos de cotizaciones

Paquete `aplicar-produccion-autorizacion-descuentos-cotizacion.sql`, después de devoluciones sucesivas. Autoriza por revisión y verifica en DB al enviar. Pendiente CI, ventas directas y aprobación de criterio de precio. No aplicado.

### PT-29.2 — Bandeja de descuentos

Paquete `aplicar-produccion-bandeja-descuentos.sql`, después de autorización por revisión. Consulta administrativa y paginación. Pendiente CI; no aplicado.

### PT-24.1 — Borradores adicionales de OT

Paquete `aplicar-produccion-borradores-adicionales-ot.sql`, posterior a bandeja de descuentos. Persistencia privada y consulta comercial, sin alterar venta/OT/kardex. Pendiente CI, no aplicado.

### PT-08.2 — Historial de recepciones parciales

Paquete `aplicar-produccion-historial-recepciones-parciales.sql`, posterior a borradores adicionales OT. Consulta única de almacén e historial sin importes. Pendiente CI; no aplicado.

### PT-29 — Auditoría y protección de envío

Paquete `aplicar-produccion-descuento-auditoria-venta.sql`, posterior a historial de recepciones. Auditoría central y bloqueo de referencias durante el envío. Pendiente CI; no aplicado.

### PT-24.1 — Envío y respuesta de adicionales

Paquete `aplicar-produccion-aprobacion-adicionales-ot.sql`, posterior a descuento/auditoría. Estados y guardias; adicional aprobado bloquea conversión antigua hasta integrar venta consolidada. Pendiente CI, no aplicado.

### PT-24.1 — Conciliación consolidada

Paquete `aplicar-produccion-alcance-consolidado-ot.sql`, posterior a aprobación presencial. Vista de alcance por RPC sin costos; envío deshabilitado por defecto hasta completar conversión. No aplicado.

### PT-24.1 — Conversión de servicios adicionales

Paquete `aplicar-produccion-conversion-adicionales-servicios.sql`, posterior a alcance consolidado. Cierre de servicios controlado, sin activar el interruptor. Pendiente CI; no aplicado.

### PT-24.1 — Conversión de repuestos adicionales

Paquete `aplicar-produccion-conversion-adicionales-repuestos.sql`, posterior al cierre de servicios. Conciliación exacta, costos y guardias de consumo. No activa ejecución, pendiente CI; no aplicado.

### PT-24.2 — Enlaces de aprobación

Paquete `aplicar-produccion-enlaces-aprobacion-cliente.sql`, posterior a conversión de repuestos. Almacena hash y respuesta, acceso por servidor; aún sin ruta pública. Pendiente CI, no aplicado.

### PT-24.2 — Corrección de enlaces de aprobación

La migración `20261207102900_enlaces_aprobacion_cliente` no compilaba: en PL/pgSQL un `case … then …` sin paréntesis dentro de un `if … then` corta la condición (error «syntax error at end of input»). Se corrigió en la misma migración porque no estaba aplicada en ninguna base, y se regeneró su paquete. Si alguien la intentó aplicar, falló completa dentro de la transacción y no dejó cambios.

### PT-26.1 — Plantillas de mensaje

Paquete `aplicar-produccion-plantillas-mensaje.sql`, posterior a enlaces de aprobación. Cinco plantillas editables por admin. No aplicado.

### PT-25.1 y PT-25.3 — Portal del cliente

Paquete `aplicar-produccion-portal-cliente.sql` (2 migraciones), posterior a plantillas. Enlace opaco por orden, lectura solo por servidor con `service_role`, vencimiento a 30 días de la entrega y revocación. No aplicado; requiere las mismas variables que `/c/`.

### PT-26.2 y PT-17.2 — Mensajes y recordatorios

Paquete `aplicar-produccion-mensajes-recordatorios.sql` (2 migraciones), posterior al portal del cliente. Registro de mensajes enviados por WhatsApp desde la orden y lista diaria de mantenimientos por avisar. No aplicado.

### PT-25.2 — Fotos y documentos en el portal

Paquete `aplicar-produccion-portal-documentos.sql` (1 migración), posterior a mensajes y recordatorios. Fotos marcadas «visible al cliente», cotizaciones enviadas y actas en PDF con el documento enmascarado, por el mismo enlace del portal y solo con `service_role`. No aplicado.

### PT-30.2 — Trabajo del mecánico sin señal

Paquete `aplicar-produccion-operaciones-sin-conexion.sql` (1 migración), posterior a fotos y documentos del portal. Aplica una sola vez, con su hora real, el cronómetro y las notas registrados sin señal; lo que cambió mientras tanto queda en conflicto con su motivo. No aplicado.

### PT-30.2 — Fotos de avance del mecánico

Paquete `aplicar-produccion-fotos-avance-mecanico.sql` (1 migración), posterior a operaciones sin conexión. Agrega una política de subida al bucket `evidencias` para el mecánico (solo fotos de vehículos de sus órdenes en curso; sin lectura ni borrado) y el registro idempotente de fotos de avance. No aplicado.

### PT-09.4 — Condición de pago de la venta

Paquete `aplicar-produccion-condicion-pago.sql` (1 migración), posterior a las fotos de avance. Agrega a `ventas_taller` la condición de pago (contado por defecto, o crédito con fecha de pago) con su auditoría, la función `definir_condicion_pago_venta` (solo admin, antes de reservar el comprobante) y reemplaza `preparar_cpe_venta` (al crédito, solo factura y con saldo pendiente; al contado, igual que antes) y `documento_venta_erp` (devuelve la condición). No aplicado.

### PT-11.5 — Cuentas sin correo y verificación en dos pasos

Paquete `aplicar-produccion-cuentas-verificacion.sql` (1 migración), posterior a la condición de pago. Agrega `registrar_accion_cuenta_erp` (solo admin y nunca sobre su propia cuenta: exige cambiar la contraseña temporal al entrar y deja la acción en la auditoría) y reemplaza `privado.rol_sistema()`: quien activó la verificación en dos pasos necesita el código (aal2) también en la base, como el administrador. Sin factores verificados, el resultado es el mismo de antes. Requiere la variable `SUPABASE_SERVICE_ROLE_KEY` en el servidor para crear cuentas y restablecer contraseñas. No aplicado.

### Correcciones de inventario (diagnóstico 2026-12-08)

Paquete `aplicar-produccion-correcciones-inventario.sql` (4 migraciones, `20261208210000` a `20261208210300`). Va después, por versión, de `cuentas-verificacion` y de los paquetes `20261208HH` de la ola 2. El orden vigente es el de `scripts/sql-produccion-integracion.test.ts`. No aplicado.

- `existencias_disponibles_erp` deja entrar también a quien tiene `inventario.ver` (rol de almacén).
- Costo promedio con saldo previo negativo:
  - la entrada se valoriza a su propio costo;
  - la diferencia queda en la columna nueva `movimientos_stock_erp.ajuste_valor`;
  - se recrea `privado.valorizar_stock_erp`;
  - se redefinen `privado.registrar_movimiento_stock_erp`, `privado.recalcular_kardex_erp` y `diagnostico_inventario_erp`.
- `ajustar_stock_erp` exige un motivo: se borra la firma `(uuid, text, text, numeric)` y queda `(uuid, text, text, numeric, text)`.
- `exportar_existencias_erp` entrega físico, reservado y disponible, igual que la pantalla.

Notas:

- No recalcula datos viejos. Un producto que ya tenía entradas con saldo previo negativo conserva su promedio hasta correr `privado.recalcular_kardex_erp`, y ese recálculo también cambia el costo de las ventas posteriores. En producción no hay existencias registradas al 2026-12-08, así que hoy no aplica.
- `ajuste_valor` se guarda, pero todavía no entra en el costo de ventas. Queda pendiente.

## Corrección de trazabilidad de mensajes (candidata 2026-12-10)

Después de `aplicar-produccion-correcciones-inventario.sql`, aplicar `aplicar-produccion-trazabilidad-mensajes.sql` (migración `20261210102500_trazabilidad_mensajes`) únicamente tras CI y aprobación del montaje. Añade estado de envío no confirmado y corrige los RPC manuales; preserva el historial, no activa proveedores ni envía mensajes. No aplicada.

## Estado de propuestas de devolución (candidato 2026-12-10)

Después de `aplicar-produccion-trazabilidad-mensajes.sql`, aplicar `aplicar-produccion-estado-propuestas-devolucion.sql` (`20261210164500_estado_propuestas_devolucion`) tras CI y aprobación del montaje. Solo cambia la lectura del historial; no activa devoluciones. No aplicado.

## Registros de inventario de revisión (candidato 2026-12-10)

Después de `aplicar-produccion-estado-propuestas-devolucion.sql`, `aplicar-produccion-registros-inventario-revision.sql` (`20261210170000_registros_inventario_revision`). Consulta admin de kardex por mes cerrado. Pendiente CI y montaje aprobado; no aplicada.

## Archivo fiscal privado (candidato 2026-12-10)

Después de `aplicar-produccion-registros-inventario-revision.sql`, aplicar `aplicar-produccion-archivo-fiscal-privado.sql` (`20261210172000_archivo_fiscal_privado`) tras CI y montaje aprobado. Crea bucket privado de solo lectura admin/caja; no aplica emisión. No aplicado.

## Consulta de pendientes fiscales (candidato)

Después de `aplicar-produccion-archivo-fiscal-privado.sql`, aplicar `aplicar-produccion-consulta-pendientes-fiscales.sql` (`20261210174000_consulta_pendientes_fiscales`) tras CI y montaje autorizado. Cola exclusiva de servicio. No aplicada.

## Devolución con crédito durante recepción parcial (candidato)

Después de `aplicar-produccion-consulta-pendientes-fiscales.sql`, `aplicar-produccion-devolucion-recepcion-parcial.sql` (`20261210180000_devolucion_recepcion_parcial`). Pendiente CI y aceptación contable; no aplicada. UI deshabilitada por defecto.

## Conciliación de créditos por proveedor (candidato)

Después de `aplicar-produccion-devolucion-recepcion-parcial.sql`, `aplicar-produccion-conciliacion-creditos-proveedor.sql` (`20261210182000_conciliacion_creditos_proveedor`). RPC de lectura admin. Pendiente CI; no aplicada.

## Revisión persistente de ejecución OT (candidata)

Después de `aplicar-produccion-conciliacion-creditos-proveedor.sql`, `aplicar-produccion-revision-ejecucion-ot.sql` (`20261211150000_revision_ejecucion_ot`). Registro privado, no altera venta ni inventario. Pendiente CI; no aplicada.

## Cierre de revisión de ejecución OT (candidato)

Después de `aplicar-produccion-revision-ejecucion-ot.sql`, `aplicar-produccion-cierre-revision-ejecucion-ot.sql` (`20261211152000_cierre_revision_ejecucion_ot`). Guardia y cierre revisado; no habilita conversión. Pendiente CI; no aplicada.

## Detalle de entrega inmutable (candidato)

Después de `aplicar-produccion-cierre-revision-ejecucion-ot.sql`, `aplicar-produccion-detalle-entrega-inmutable.sql` (`20261211154000_detalle_entrega_inmutable`). Solo captura nuevas salidas; no modifica actas históricas. Pendiente CI; no aplicada.

## Correo de cotización (candidato)

Después de `aplicar-produccion-detalle-entrega-inmutable.sql`, `aplicar-produccion-correo-cotizacion.sql` (`20261211160000_correo_cotizacion`). RPC de servicio y registro privado, desactivado por defecto; no aplicada. Pendiente CI y autorización del proveedor.

## Cierre acumulado de devolución (candidato)

Después de `aplicar-produccion-correo-cotizacion.sql`, `aplicar-produccion-cierre-acumulado-devolucion.sql` (`20261211162000_cierre_acumulado_devolucion`). No activa el interruptor. Pendiente CI y aceptación contable; no aplicada.

## Trazabilidad devolución taller (candidato)

Después de `aplicar-produccion-cierre-acumulado-devolucion.sql`, `aplicar-produccion-trazabilidad-devolucion-taller.sql` (`20261211164000_trazabilidad_devolucion_taller`). Solo lectura, no aplicada. Pendiente CI.

## Devolución de taller consolidado (candidato)

Después de `aplicar-produccion-trazabilidad-devolucion-taller.sql`, `aplicar-produccion-devolucion-taller-consolidado.sql` (`20261211170000_devolucion_taller_consolidado`). No habilita el nuevo interruptor. Pendiente CI, revisión contable y aceptación; no aplicada.

## Devoluciones sucesivas taller (candidato)

Después de `aplicar-produccion-devolucion-taller-consolidado.sql`, `aplicar-produccion-devoluciones-sucesivas-taller.sql` (`20261211172000_devoluciones_sucesivas_taller`). Conserva interruptores apagados; no aplicada. Pendiente CI, revisión contable y aceptación.

## Devolución taller multi-origen (candidato)

Después de `aplicar-produccion-devoluciones-sucesivas-taller.sql`, `aplicar-produccion-devolucion-taller-multi-origen.sql` (`20261211174000_devolucion_taller_multi_origen`). Sin activar interruptores; pendiente CI y revisión contable, no aplicada.

## Reembolso parcial banco (candidato)

Después de `aplicar-produccion-devolucion-taller-multi-origen.sql`, `aplicar-produccion-reembolso-parcial-banco.sql` (`20261211180000_reembolso_parcial_banco`). Interruptor banco_habilitado=false; no aplicada. Pendiente CI y aprobación contable.

Corrección del paquete reembolso parcial banco: sincronizado con migración no aplicada tras fallo de sintaxis en restauración 48890416748. Requiere nueva restauración y CI.

## Snapshot de firma acta (candidato)

Después de `aplicar-produccion-reembolso-parcial-banco.sql`, `aplicar-produccion-snapshot-firma-acta.sql` (`20261211182000_snapshot_firma_acta`). Solo nuevos registros de firma, no backfill. No aplicada. Pendiente CI y revisión documental.

Segundo ajuste del candidato bancario tras CI 48891455292: referencias bancarias obligatorias en cabecera de devolución; paquete y fuente sincronizados, sin cambios productivos.

## Archivo de versión firma acta (candidato)

Después de `aplicar-produccion-snapshot-firma-acta.sql`, `aplicar-produccion-archivo-version-firma-acta.sql` (`20261211184000_archivo_version_firma_acta`). Copias reconstruidas privadas de hasta 2 MiB; no aplicada. Revisar almacenamiento y aceptación antes de montaje.

Después de `aplicar-produccion-lectura-agrupada-archivos-firma.sql`, `aplicar-produccion-recepcion-preliminar.sql` (`20261216120000_recepcion_preliminar`). Agrega `actas.revisada_en` (hora de emisión del acta, fijada por la base), exige la cotización autorizada y vigente (aprobada o convertida, con la OT no cancelada) para emitir el acta de ingreso y rechaza firmar la recepción preliminar. El código publicado funciona antes y después de aplicarlo. **Aplicado el 2026-12-19.**

Después de `aplicar-produccion-recepcion-preliminar.sql`, `aplicar-produccion-presentacion-firma-acta.sql` (`20261216130000_presentacion_firma_acta`). Guarda el PDF exacto presentado antes de firmar (hasta 8 MiB, inmutable, con SHA-256 y huella del contenido del acta) y exige que toda firma nueva se registre sobre su documento. Las firmas anteriores conservan la copia reconstruida. Solo el servidor guarda el PDF, con la clave de servicio: **antes de aplicarlo, configura `SUPABASE_SERVICE_ROLE_KEY` en Vercel**; sin ella la firma en pantalla queda deshabilitada y se firma en papel. El código publicado funciona antes y después de aplicarlo. **Aplicado el 2026-12-19.**

Después de `aplicar-produccion-presentacion-firma-acta.sql`, `aplicar-produccion-interruptores-operativos.sql` (`20261218100000_interruptores_operativos`). Agrega `interruptores_erp` y `cambiar_interruptor_erp` (solo admin, con motivo e historial inmutable) para habilitar desde Configuración → Interruptores operativos el envío de adicionales de OT, las devoluciones parciales, las de taller y el reembolso por banco. No cambia el estado actual: todo sigue apagado hasta que el administrador lo habilite. **Aplicado el 2026-12-19.**

Después de `aplicar-produccion-interruptores-operativos.sql`, `aplicar-produccion-comunicacion-baja.sql` (`20261218110000_comunicacion_baja`). Agrega `bajas_cpe_erp` y sus funciones (preparar, iniciar envío, registrar respuesta solo con clave de servicio, por consultar), el estado `anulado` del comprobante y las protecciones: baja y nota de crédito se excluyen, sin cobros durante la baja, y la venta se anula solo con la baja aceptada. **Aplicado el 2026-12-19.**

Después de `aplicar-produccion-comunicacion-baja.sql`, `aplicar-produccion-bajas-pendientes-servicio.sql` (`20261218120000_bajas_pendientes_servicio`). Cola `bajas_pendientes_servicio`, exclusiva de la clave de servicio, para que la consulta automática siga también las bajas pendientes en el proveedor (solo consulta, nunca reenvía). **Aplicado el 2026-12-19.**

Después de `aplicar-produccion-bajas-pendientes-servicio.sql`, `aplicar-produccion-nota-credito-parcial.sql` (`20261218130000_nota_credito_parcial`). Tabla `notas_credito_parciales_erp`, funciones para reservar, enviar y registrar la NC parcial de una propuesta de devolución, cola `notas_parciales_pendientes_servicio` para la consulta automática y reemplazo de `privado.ejecutar_devolucion_parcial_erp` y `solicitudes_devolucion_parcial_erp`: la devolución de una venta con comprobante se ejecuta solo con su NC parcial aceptada. **Aplicado el 2026-12-19.**

Después de `aplicar-produccion-nota-credito-parcial.sql`, `aplicar-produccion-limpieza-intentos-enlace.sql` (`20261218140000_limpieza_intentos_enlace`). Función `limpiar_intentos_enlace_servicio`, solo clave de servicio, que borra los contadores de intentos de los enlaces del cliente con más de una hora; la llama `/api/cron/limpieza`. **Aplicado el 2026-12-19.**

Después de `aplicar-produccion-limpieza-intentos-enlace.sql`, `aplicar-produccion-correo-comprobante.sql` (`20261218150000_correo_comprobante`). Registro privado de envíos del comprobante por correo (hasta 3 por comprobante, nunca dos a la vez), `estado_correo_comprobante_erp` (admin y caja) y reserva/resolución solo con la clave de servicio. **Aplicado el 2026-12-19.**

Después de `aplicar-produccion-cuentas-y-facturar.sql`, `aplicar-produccion-contabilidad.sql` (`20261223100000_contabilidad_base`, `20261223110000_contabilidad_libros`, `20261223120000_registro_ventas_notas_parciales`). Crea el plan de cuentas, los asientos manuales, el cierre de mes y las funciones de los libros, solo para administración; el Registro de Ventas suma las notas de crédito parciales. No modifica datos existentes. El código de PT-33 se publica antes por decisión del negocio (2026-12-23): hasta que se aplique, Contabilidad muestra «Contabilidad por activar», el Registro de Ventas sigue sin las notas parciales y el resto funciona igual. **Pendiente de aplicar.**

Después de `aplicar-produccion-contabilidad.sql`, `aplicar-produccion-reportes-programados.sql` (`20261223130000_reportes_programados`). Crea la programación de reportes por correo y su historial. No envía nada por sí solo: hace falta Gmail conectado y un reporte programado en Reportes → Programar envíos. Probado en PGlite: se aplica una vez y rechaza la segunda. **Pendiente de aplicar.**

Después de `aplicar-produccion-reportes-programados.sql`, `aplicar-produccion-correo-documentos.sql` (`20261224100000_correo_documentos`). Agrega el correo del proveedor, el envío de estado de cuenta, actas y orden de compra, y la bandeja de correos enviados. Reemplaza las funciones de correo de cotización y comprobante para guardar el destinatario y permitir otro intento cuando se comprobó que el anterior no salió. No envía nada por sí solo. Probado en PGlite: se aplica una vez y rechaza la segunda. **Pendiente de aplicar.**
