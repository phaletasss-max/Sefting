# Sefting ERP — SQL pendientes de aplicación

**Estado al 04/12/2026:** desarrollo web primero. No aplicar migraciones en producción ni crear datos de prueba. El responsable de Supabase confirmará la aplicación antes de promover la rama.

## Inventario de paquetes pendientes

| Orden | Migración | SQL para producción | Función | Estado |
|---|---|---|---|---|
| 31 | `20261204000100_actas_danos.sql` | [aplicar-produccion-actas-danos.sql](../supabase/aplicar-produccion-actas-danos.sql) | Conserva en `actas.revision.danos` una lista de daños por zona, tipo y observación. | Pendiente de aplicación |

### 31 — Inspección de daños

- Requiere `20261203002300_entrega_con_saldo` (base anterior de 30 migraciones).
- Añade la función privada `privado.validar_danos_acta(jsonb)` y reemplaza `privado.revision_acta(jsonb)` mediante una migración nueva. No crea tablas ni altera actas históricas.
- Admite hasta 30 daños, 11 zonas, 9 tipos y observaciones de 1 a 300 caracteres. Mantiene los permisos existentes.
- El paquete de producción usa una transacción y rechaza aplicaciones duplicadas o una base sin la migración anterior.
- Validado con PGlite sobre las 30 migraciones anteriores; una primera ejecución funciona y una segunda se rechaza.
- **Riesgo si se publica antes:** la función anterior puede descartar el nuevo campo de daños. No usar la vista previa para registrar vehículos reales mientras falte este SQL.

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

## Cotizaciones PT-03 (pendiente de diseño SQL)
Se mantiene la tabla antigua y sus RPC. El editor web es un borrador local sin efectos comerciales. PT-03.1 debe definir tablas de cabecera/líneas, correlativos, vigencia, migración histórica y compatibilidad con las RPC antiguas del taller; PT-03.2 define estados, versiones y aprobación. El contador debe confirmar tasa y método de redondeo. No existe todavía un paquete SQL para cotizaciones; no modificar las 31 migraciones previas.

PDF de cotizaciones: reutiliza las lecturas existentes. El documento histórico usa sus totales almacenados; el de prueba calcula estimaciones en servidor y no registra nada. El PDF del nuevo esquema se conectará tras PT-03.1/2; sin SQL adicional en este bloque.

Catálogo de cotizaciones: se reutilizan RPC de lectura existentes, sin SQL adicional. Futuro esquema: persistir identificador de producto/servicio, descripción y precio de la versión, afectación confirmada, unidad y eventual reserva separada.

Flujo comercial: simulación local de estados y versiones, conversión e indicadores. Pendiente definir RPC transaccionales, vigencia oficial en Lima, idempotencia, autorización y registro de aprobaciones, versiones inmutables y conversión sin duplicar operaciones. No se añaden migraciones.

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

PT-03.4 / PT-14: contexto de visita y estado fiscal en lectura. Contrato de catálogo: public.productos.legacy_id (texto) y tipo; revalidar y congelar líneas del catálogo al guardar oficialmente. La identidad de cliente y vehículo debe provenir de visita en SQL. CPE se enlaza por venta_id, no por descripción. Pendientes RPC de cotización, conversión por línea, homologación, XML/CDR privados. Sin migración nueva.

## PT-02.1 Catálogo e inventario

El maestro existente permite altas, edición y desactivación. Falta unidad fiscal explícita, stock mínimo/máximo por política, ubicación, precios mayoristas y referencia privada de imagen. El servicio no maneja stock. Mantener SKU único, tipo inmutable, costos privados y validar unidad fiscal/afectación con configuración aprobada antes de emitir CPE. Para exportaciones grandes, RPC consistente y paginado; no suprimir resultados en silencio. No se creó migración para la corrección del formulario y Excel.

PT-21.4/5: seguimiento de registros y días calendario calculados desde datos actuales; pendiente ot_eventos inmutable con actor, transición y fecha; fecha prometida, días de gracia, alertas y paginación completa. No confundir hitos de registros vigentes con auditoría. SQL y Supabase se difieren íntegramente a la fase final.
