# Prioridad: documentos y flujo de taller

Requisito del negocio: diagnóstico y solicitud → cotización desglosada → autorización del cliente → acta de ingreso breve → ejecución por línea → venta/comprobante → conformidad con las mismas líneas de venta, sin precios, recomendaciones y firmas.

- No incluir trabajos pospuestos como ejecutados. No afirmar atención del 100 % de lo cotizado si el cliente difirió líneas. Guardar la decisión y motivo.
- Ingreso: placa, cliente, km, combustible, llaves, observación visual breve, referencia de cotización aprobada y trabajos autorizados, firmas. El detalle de inspección puede imprimirse aparte con detalle=1.
- Salida: cantidad, unidad y descripción de cada línea de la venta vigente, a partir del mismo RPC y transformación de documento de venta. No completar con el texto presupuestado cuando no hay venta. Mostrar conformidad registrada, no predeterminada, receptor y responsable, observaciones/recomendaciones y firmas. Las fechas actuales son ingreso y entrega, no necesariamente inicio/fin técnico.
- Las referencias UUID no son correlativos de acta/servicio/OT. No inventarlos. Los documentos se generan desde registros vigentes; falta congelar el documento al firmar y conservar versiones.
- La visita inicia con una **recepción preliminar** (km, combustible, motivo, fallas y fotos) que no es el acta de ingreso. El acta se emite y firma solo con la cotización autorizada; la base lo exige y el PDF muestra las horas reales de recepción, emisión y aprobación (2026-12-16, ver PT-20). El retiro sin trabajo cierra sin acta de ingreso firmada.
- Próxima integración SQL: PT-03.1/2/4/5, PT-21, PT-23 y ampliación PT-20: líneas autorizadas inmutables, ejecución y diferimiento con motivo, conversión solo de líneas ejecutadas/entregadas, garantía e integridad de comprobantes, correlativos, inicio/fin técnico, recomendaciones específicas, firma y snapshot de salida. Revisar en PGlite con permisos y flujo completo. No aplicar en producción hasta autorización.
- La boleta/factura conserva sus reglas fiscales y el control existente de entrega con saldo resuelto. El nuevo PDF no emite ni certifica un CPE.
- Ejemplos y pruebas exclusivamente ficticios. No incorporar al repositorio el documento recibido del cliente.

## Refinamiento de formatos

Cabecera empresarial, datos en fichas de dos columnas, tabla de conformidad de tres columnas con bordes, encabezado repetido y filas alternas. UUID completos etiquetados como referencias, nunca como correlativos. Recomendaciones y constancia final separadas. Las plantillas manuales incluyen campos de venta/comprobante y fecha de firma. La secuencia y snapshots pendientes no cambian.

## Aprobación del negocio

Formato aprobado por el cliente. Constancia dinámica basada en empresa, cliente, recepción y detalle vigente; no afirma cumplimiento del 100 % sin comprobar las líneas autorizadas. Marca de agua tenue del logo original en actas compactas, cotizaciones y generador PDF interno común. Orden existente con logo, RUC y referencias reales; no se añade información comercial al acceso del mecánico. Pendiente el detalle por línea y documentos inmutables.

## Revisión persistente del alcance (candidata 2026-12-11)

PT-03/21/23/20: administración guarda una revisión por línea autorizada desde el alcance real (principal y adicionales), después de calidad y antes de venta vigente. Snapshot y decisiones inmutables, motivos obligatorios para diferidos, totales preliminares calculados en SQL, idempotencia por UUID, comparación del alcance recibido con el real, evento de OT e historial admin/vendedor. No certifica ejecución, no modifica consumos, ventas ni CPE; la conversión ordinaria aún no consume estas decisiones. Pendiente conectar cierre comercial de principal sola, impedir cobro de líneas diferidas, validar consumos y snapshots de documentos, y revisar en preview. No se modifica el interruptor de conversión consolidada.

## Cierre comercial basado en revisión (candidato 2026-12-11)

La guardia de INSERT de venta conserva el bloqueo de adicionales y rechaza conversiones ordinarias si la última revisión contiene diferimientos, cambió el alcance o no cuadran importes/principal. El cierre consolidado existente reutiliza la última revisión exacta y admite principal sin adicionales cuando se guardó revisión; conserva comprobación de calidad, consumos netos, precio exacto, PEN, IGV representable, idempotencia y bloqueo de CPE/reversión. Una revisión anterior a un cambio del interruptor debe renovarse. Interfaz presenta decisiones de solo lectura para confirmar. Sin revisión, el flujo antiguo se conserva; el interruptor sigue apagado. No habilitar en producción: faltan documentos, reversión, compatibilidad fiscal, cierre sin importe, cantidades parciales y aceptación autenticada. Pendiente CI.

## Detalle de conformidad conservado al entregar (candidato 2026-12-11)

Nueva tabla privada e inmutable por acta de salida. Trigger de entrega copia únicamente cantidades, tipos y descripciones de la venta vigente, ordenadas por línea, referencia de nota y CPE al momento de la entrega. Si no hay venta conserva lista vacía. PDFs compacto y detallado usan la copia; el formato detallado deja de sustituir trabajos por descripción de cotización/OT. Actas anteriores conservan impresión con aviso explícito de datos actuales; no se reconstruye historia. Sin importes, acceso admin/vendedor/caja. Esto congela solo el detalle comercial; nombres, revisiones, fotos, firmas, marca de agua y demás elementos siguen dinámicos. Pendiente CI, prueba de cierre consolidado con entrega y snapshot integral firmado. No cierre oficial.

## Corrección CI y recorrido de integración (2026-12-11)

CI 48865358999: 274/277, tres fallos SQLSTATE 42702 por variable `revision` ambigua en la actualización de cotización. Se renombra a `v_revision_ejecucion` y se califica `cot.revision` en migración candidata y paquete SQL aún no aplicados. No se cambia ningún SQL aplicado. Se amplía el test de revisión para comprobar bloqueo de entrega con saldo, cobro de S/118, entrega y copia de una sola línea realizada, más acceso denegado al mecánico. Pendiente nuevo CI y restauración. No habilitar el interruptor en producción.

## Estado verificado (2026-12-11)

Revisión, cierre comercial y copia de detalle: CI 48866628783 (277/277) y restauración 48866628800 aprobados, integrados mediante c114938. El acta conserva solo detalle comercial. Continúan pendientes snapshot integral firmado, recepción preliminar antes de aprobación, compatibilidad fiscal y aceptación manual. Ver matriz de salida.

## Contexto inmutable por firma (candidato 2026-12-11)

Al insertar una firma, se conserva en tabla privada el contexto del acta concreta, empresa, cliente, vehículo, revisión, referencias de OT/cotización, detalle comercial original de salida, piezas retiradas y manifiesto de fotos vigentes. Cada firma es su propio evento; una nueva firma no reemplaza la copia anterior y las anulaciones se muestran desde el registro original. Roles admin/vendedor/caja, sin escritura directa ni reconstrucción histórica. Interfaz de historial por acta. No se modifica el PDF dinámico todavía; falta generar y guardar bytes exactos, verificar huellas de imágenes y logo, presentar contenido al firmante y enlazar versión al PDF, sin atribuir consentimiento criptográfico. Pendiente CI.

## Archivo de copia histórica por firma (candidato)

Administración puede reconstruir explícitamente un PDF desde un solo contexto de firma conservado. Portada aclara que no es original mostrado antes de firmar; omite logo histórico no conservado. Se comprueba existencia, tamaño y contenido procesable de firma/fotos; huellas SHA-256 de imágenes al reconstruir (no al firmar) y del PDF final. Archivo privado bytea acotado a 2 MiB, creación atómica, RPC escritura solo service_role con actor admin, lectura por roles permitidos, no sobrescritura, descarga verifica hash y bloquea firma anulada. Sin regeneración automática. Pendiente CI, prueba real de Storage, capacidad/retención BD, presentación del PDF previo a firma y conservación del original exacto. No cierre oficial.
