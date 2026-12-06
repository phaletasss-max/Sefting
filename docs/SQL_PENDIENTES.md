# Sefting ERP — SQL pendientes de aplicación

Al 05/12/2026, los paquetes están validados en bases locales. El responsable de Supabase aplicará el SQL en producción y confirmará el diagnóstico antes de promover la rama.

## Inventario de paquetes pendientes

| Orden | Migración                                  | SQL para producción                                                                                      | Función                                                                             | Estado                  |
| ----- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ----------------------- |
| 31    | `20261204000100_actas_danos.sql`           | [aplicar-produccion-actas-danos.sql](../supabase/aplicar-produccion-actas-danos.sql)                     | Conserva en `actas.revision.danos` una lista de daños por zona, tipo y observación. | Pendiente de aplicación |
| 32    | `20261206000100_cotizaciones_erp.sql`      | [aplicar-produccion-cotizaciones-erp.sql](../supabase/aplicar-produccion-cotizaciones-erp.sql)           | Migra presupuestos históricos y guarda borradores con líneas y totales en SQL.      | Pendiente de aplicación |
| 33    | `20261206000200_cotizaciones_estados.sql`  | [aplicar-produccion-cotizaciones-estados.sql](../supabase/aplicar-produccion-cotizaciones-estados.sql)   | Registra estados y versiones de las cotizaciones con líneas.                        | Pendiente de aplicación |
| 34    | `20261206000300_cotizaciones_pantalla.sql` | [aplicar-produccion-cotizaciones-pantalla.sql](../supabase/aplicar-produccion-cotizaciones-pantalla.sql) | Calcula importes en vivo y habilita filtros de vendedor y próximo vencimiento.      | Pendiente de aplicación |
| 35    | `20261206000400_cotizacion_visita.sql`     | [aplicar-produccion-cotizacion-visita.sql](../supabase/aplicar-produccion-cotizacion-visita.sql)         | Vincula a la visita la versión con líneas aprobada.                                 | Pendiente de aplicación |
| 36-43 | `20261207040100` a `20261207040800` (régimen tributario, ventas suspendidas, aprobación de compras, CxP manual) | [aplicar-produccion-regimen-compras.sql](../supabase/aplicar-produccion-regimen-compras.sql) | Historial del régimen y parámetros por año, comprobantes permitidos, topes, Registro de Ventas y Compras, obligaciones (PT-32); ventas suspendidas (PT-09.1); orden de compra con aprobación (PT-08.1); CxP manual e historial de costos (PT-08.4). Reemplaza `public.actualizar_regimen_tributario`. | Pendiente de aplicación |
| 44-48 | `20261207050000` a `20261207050400` (configuración, parámetros, catálogos editables, Demo/RUC, exportaciones) | [aplicar-produccion-configuracion.sql](../supabase/aplicar-produccion-configuracion.sql) | Empresa y logo editables, series y parámetros, puntos del acta y catálogos editables, vista Demo/RUC de ventas y exportaciones a Excel (PT-11.1, 11.3, 11.4, 13.1, 13.2). Reemplaza `privado.revision_acta` conservando los daños de la 31. | Pendiente de aplicación |
| 49    | `20261207060000_convertir_cotizacion.sql` | [aplicar-produccion-convertir-cotizacion.sql](../supabase/aplicar-produccion-convertir-cotizacion.sql) | Convierte una cotización aprobada (taller o mostrador) a venta con las mismas líneas y totales, enlazando ambos registros (PT-03.5). | Pendiente de aplicación |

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

## Contratos previstos, todavía sin SQL nuevo

- PT-16.1: fotos privadas en Storage, metadatos por visita, límites, permisos y validación del servidor.
- PT-16.3: firmas PNG privadas con identificación del firmante, vinculación al acta y opción en papel; depende de PT-16.1.
- PT-16.4: comparación de evidencia de ingreso y salida; depende de PT-16.1.

Las vistas laterales usan las mismas zonas persistidas de la migración 31: no requieren una migración adicional. Cualquier SQL nuevo se agregará aquí con dependencias, efectos y pruebas.

## Avance web de evidencias

La ruta /sistema/actas/evidencias es un laboratorio autenticado sin persistencia. Utiliza solamente datos ficticios; imágenes Blob locales y trazos de canvas se pierden al salir. No se integran en las actas oficiales, no se crean filas ni se envían archivos. El control de tipo y tamaño del navegador es orientativo y no reemplaza la inspección real del contenido. Para completar PT-16.1/3/4 faltan las migraciones, políticas privadas de Storage, RPC con permisos, validación y compresión del servidor, vínculo transaccional con el acta y pruebas de acceso y PDF. Mantener la firma en papel hasta entonces.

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

## PT-09.1 Ventas suspendidas

Adelanto integrado al formulario real con almacenamiento temporal de esta pestaña por operador/cliente, no centralizado. Futuro SQL: cabecera y líneas de borrador con propietario, estado, fechas y cliente; RLS propietario/admin, RPC guardar/retomar/anular/convertir con bloqueo e idempotencia, sin stock ni caja hasta confirmar. Al confirmar revalidar cliente, precio y existencia y vincular una única venta. Sin migración nueva.

## PT-08.1 Aprobación de compras

PDF de orden existente y evaluación auxiliar del tope. Pendiente SQL de borrador, por aprobar, aprobada y recibida; tope configurable y autorización admin sobre tope, bloqueo de edición y recepción sin aprobación, auditoría e idempotencia. No ampliar rol vendedor ni exponer costos hasta integrar permisos. Sin migración nueva.

## Integración documental prioritaria (PT-03, PT-20, PT-21, PT-23)

Ver [contrato consolidado](CONTRATO_INTEGRACION_TALLER.md). Los formatos aprobados se generan a partir de las lecturas existentes; falta persistir las relaciones, el estado de ejecución, los correlativos y las versiones de documento. No hay migración nueva para este bloque.

PT-03.4 / PT-14 vincula la aprobación comercial con la visita y consulta el estado fiscal a partir de `venta_id`. Quedan pendientes la conversión por línea, la homologación y el almacenamiento privado de XML y CDR.

## PT-02.1 Catálogo e inventario

El maestro existente permite altas, edición y desactivación. Falta unidad fiscal explícita, stock mínimo/máximo por política, ubicación, precios mayoristas y referencia privada de imagen. El servicio no maneja stock. Mantener SKU único, tipo inmutable, costos privados y validar unidad fiscal/afectación con configuración aprobada antes de emitir CPE. Para exportaciones grandes, RPC consistente y paginado; no suprimir resultados en silencio. No se creó migración para la corrección del formulario y Excel.

PT-21.4/5: seguimiento de registros y días calendario calculados desde datos actuales; pendiente ot_eventos inmutable con actor, transición y fecha; fecha prometida, días de gracia, alertas y paginación completa. No confundir hitos de registros vigentes con auditoría. SQL y Supabase se difieren íntegramente a la fase final.

### 44-48 — Configuración, Demo/RUC y exportaciones

- Requiere el paquete 36-43 (`20261207040800_cxp_manual_historial_costos`); se niega a correr antes. Un solo paquete transaccional con las cinco migraciones; probado en PGlite: se aplica una vez y rechaza la segunda.
- Tras aplicarlo, el logo puede subirse desde Configuración → Empresa; si no hay logo en la base, los PDF siguen usando el archivo actual.
- Pasos manuales de operación (PT-18.2 restauración de prueba, PT-18.4 alerta de errores en Vercel, PT-18.5 capturas y `supabase/datos-ejemplo.sql` solo en un proyecto de pruebas): ver `docs/manual/operacion.md`.

### 36-43 — Régimen tributario, ventas suspendidas y compras

- Requiere `20261206000400_cotizacion_visita`. Aplicar **antes** del paquete 44-48. Probado en PGlite: se aplica una vez y rechaza la segunda.
- Ningún tope, UIT ni obligación queda fijo: se cargan como parámetros con fuente y fecha. **El contador debe confirmar** la UIT y los topes del año, desde qué mes rige el régimen migrado, si los topes se miden con o sin IGV y sobre qué ventas, el formato PLE o SIRE, el IGV de compras (hoy estimado), las obligaciones y si una factura emitida antes de pasar a NRUS admite nota de crédito.
- Pendiente del negocio: cuándo caducan las ventas suspendidas. La CxP manual aún no entra en los totales del dashboard.
