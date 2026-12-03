# Facturación de servicios de Sefting

## Registro de documentos de servicio

Desde una visita del taller, administración y caja pueden registrar una constancia interna o un borrador de boleta o factura. El registro guarda la placa, el receptor, el detalle del servicio y los importes en soles. Para el borrador de factura se exige un RUC de 11 dígitos. PostgreSQL calcula el total y registra la creación en la auditoría.

En **Finanzas → Facturación de servicios** se pueden consultar los registros y descargar el PDF o el XML propio de Sefting. Ambos llevan un aviso de falta de validez tributaria. El XML usa el espacio de nombres `urn:sefting:documento-interno:1`. La emisión fiscal, el XML UBL firmado, la respuesta de SUNAT y el registro de cobros quedan pendientes.

Para habilitar el módulo en producción, aplica primero la migración `20261202042200_facturacion_interna.sql` al Supabase de Sefting y publica después la aplicación.

Este documento define el alcance funcional y la arquitectura. Para implementarlo, usa [PROMPT_FACTURACION_SEFTING.md](PROMPT_FACTURACION_SEFTING.md). Para pasar a SUNAT, sigue [SUNAT-ACTIVACION.md](SUNAT-ACTIVACION.md).

## Alcance

El módulo vive en el panel privado de Sefting. La unidad operativa es la visita del vehículo. Los conceptos facturables describen servicios prestados. El movimiento de repuestos sigue perteneciendo al inventario del taller. La forma de desglosar materiales cuando proceda se valida con contabilidad antes de la emisión real.

| Documento                             | Uso                                                         | Efecto en el sistema                                                                   |
| ------------------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Constancia interna de servicio o pago | Respaldo para el taller y el cliente                        | PDF marcado «Documento interno sin validez tributaria». Serie interna distinta.        |
| Boleta electrónica                    | Comprobante tributario, según los requisitos del adquirente | XML y firma según la modalidad. Envío, seguimiento de validación y entrega al cliente. |
| Factura electrónica                   | Comprobante tributario para el adquirente que corresponda   | Flujo electrónico y validación del documento tributario del receptor.                  |
| Nota de crédito o débito              | Ajuste de un comprobante electrónico                        | Referencia al comprobante original y motivo según la normativa aplicable.              |

La constancia puede coexistir con un comprobante fiscal para el mismo cobro. Emitir un documento no crea un pago nuevo. Una cotización aceptada tampoco crea otro ingreso de caja por sí sola.

## Pantallas y flujo de trabajo

1. **Visita → Facturación.** Mostrar la cotización, la orden y los documentos asociados. Permitir preparar conceptos de servicio, cantidades, descuentos, montos e impuestos. El subtotal de la cotización actual es orientativo y no existe un detalle tributario previo en esa tabla.
2. **Cobros.** Registrar abonos y saldo. Mostrar método, fecha, referencia y operador. Las correcciones se registran como reversos auditados. El módulo no declara conciliada una caja si aún no existe un cierre o un asiento integrado.
3. **Comprobantes.** Elegir constancia, boleta o factura. Previsualizar datos, moneda, impuestos y total. Para documentos fiscales, validar al receptor y congelar el contenido al solicitar la emisión. Mantener enlaces a la visita y al cliente.
4. **Configuración fiscal.** Solo administración con MFA. Mostrar emisor, modalidad, ambiente, series, estado de credenciales y último resultado de prueba. Las credenciales se registran o rotan mediante escritura segura. Después de guardarlas, el formulario solo muestra estado y referencias enmascaradas.
5. **Seguimiento.** Filtrar por documento, serie o número, tipo, fecha y estado. Mostrar el motivo de rechazo y las acciones pertinentes. Guardar intentos de entrega independiente del estado tributario.

Si la conexión fiscal está desactivada, la administradora puede usar constancias, registrar cobros y preparar borradores fiscales. En ese modo no se puede reservar una numeración fiscal definitiva ni descargar un archivo que se presente como comprobante electrónico emitido.

## Datos e invariantes

Reusar `clientes`, `visitas`, `cotizaciones`, `ordenes_trabajo` y `perfiles`. Hoy `clientes.documento` es texto y no identifica el tipo de documento. El borrador debe pedirlo explícitamente y validar su coherencia con el tipo de comprobante. No inferir RUC solo por longitud. Al consolidar el comprobante, guardar la identidad y los datos fiscales como instantánea, independiente de futuras ediciones.

| Entidad propuesta                              | Responsabilidad                                                                                                          |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `facturacion_config`                           | Una configuración por emisor y ambiente. Referencias a secretos, proveedor y estado de habilitación.                     |
| `comprobante_series`                           | Serie por emisor, ambiente y tipo. Separar números internos y tributarios.                                               |
| `comprobantes`, `comprobante_items`            | Vínculos con visita y cliente, instantáneas, líneas, base imponible, impuesto, totales, referencias y tipo de documento. |
| `cobros_servicio`, `cobro_comprobante`         | Cobros inmutables, reversos y asignación a documentos sin duplicar ingresos.                                             |
| `comprobante_envios`                           | Solicitudes, intentos, respuesta normalizada, correlación, fecha y estado.                                               |
| `comprobante_archivos`, `comprobante_entregas` | Referencias privadas al XML, PDF y constancia de respuesta cuando corresponda. Registro separado de intentos de entrega. |

- Usar `numeric` en Postgres. Redondeo por línea y documento con vectores de prueba aprobados para la vía de emisión elegida. Separar las afectaciones tributarias de las líneas. No aplicar automáticamente el 18% fijo de la cotización a todos los casos fiscales.
- Asignar serie y número y encolar el envío en una sola transacción. Restricción única por emisor, ambiente, tipo, serie y número. No reutilizar números reservados. Los rechazos se tratan según la modalidad, sin borrar el historial ni cambiar el original.
- Permitir reintentos con la misma clave de idempotencia y el mismo documento firmado. Tras una respuesta incierta, consultar el envío antes de volver a transmitir. Si el proveedor no puede confirmar el resultado, marcarlo para revisión humana.
- Usar estados diferenciados para borrador, envío pendiente, envío incierto, aceptación, aceptación con observación y rechazo. Las bajas, anulaciones y notas registran su propio trámite y resultado. La constancia interna se mantiene en un flujo separado.
- RLS con denegación por omisión. Administración configura y emite con MFA. Caja solo recibe los permisos de cobro o consulta que se aprueben. Mecánica sigue trabajando desde la orden técnica, separada de importes y datos fiscales.
- Archivos privados con acceso autenticado. Evitar que los logs, la auditoría o las capturas incluyan credenciales, XML completo o datos personales innecesarios. La auditoría registra actor, acción, documento y resultado resumido.

## Entrega al cliente

Cada comprobante electrónico conserva sus artefactos y la evidencia de validación definida para su modalidad. El envío por correo usa un proveedor configurado y registra resultado y reintentos. El PDF o un enlace de acceso controlado puede compartirse manualmente por WhatsApp cuando ese canal esté aprobado. Entregar el PDF por sí solo no sustituye el trámite electrónico.

La política inicial del sistema será enviar automáticamente solo después de una validación aceptada. Es una decisión operativa conservadora del ERP. La entrega manual y el tratamiento de plazos se ajustan posteriormente a la modalidad confirmada por contabilidad.

## Criterio de cierre

El módulo interno queda completo cuando se puede registrar un cobro, emitir su constancia, descargarla y preparar un borrador fiscal desde una visita real de pruebas. La emisión electrónica queda completa cuando el ambiente de prueba acepta los casos aprobados y el equipo valida archivo, respuesta, numeración, entrega, reintento y permisos. El paso a producción se aprueba por separado.
