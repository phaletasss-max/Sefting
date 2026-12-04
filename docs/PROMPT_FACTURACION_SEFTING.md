# Prompt de implementación · Facturación Sefting

Implementa Facturación en el ERP privado de Sefting. Lee [FACTURACION-SEFTING.md](FACTURACION-SEFTING.md), [SUNAT-ACTIVACION.md](SUNAT-ACTIVACION.md), [SISTEMA.md](SISTEMA.md), [AVANCE.md](AVANCE.md) y las migraciones antes de editar. Usa el sistema anterior (Apps Script) solo como referencia de lo que usaba el negocio ([REFERENCIA_SISTEMA_ANTERIOR.md](REFERENCIA_SISTEMA_ANTERIOR.md)), no como algo a copiar, y conserva el flujo de visitas del taller. Trabaja en una rama nueva desde la versión administrativa acordada. Abre un PR con pruebas y capturas ficticias. Respeta las aprobaciones separadas de migraciones remotas y despliegue de producción.

## Primera entrega ejecutable sin credenciales SUNAT

- Añade migraciones locales para documentos, conceptos, series internas, cobros y reversos. Protege tablas y RPC por rol y MFA donde corresponda. Conserva claves foráneas, trazabilidad y atomicidad.
- Añade `/sistema/facturacion` y el acceso desde una visita. Implementa cobros de servicios, constancia interna con PDF marcado y borradores de boleta y factura. Incluye persistencia, edición de borrador, estados vacíos y validación de duplicados. En esta entrega el envío externo está desactivado.
- Valida montos en las acciones de servidor y en el RPC. No copiar el subtotal global de `cotizaciones` como si ya fuera una relación de ítems fiscales. Puede sugerirse como referencia visible.
- Integra la configuración con una acción restringida a administración. Permite guardar ajustes no sensibles y mostrar qué configuraciones siguen incompletas. La configuración de credenciales reales pertenece a la segunda entrega. El modo simulado usa resultados identificados como simulación y no genera números ni archivos presentados como válidos ante SUNAT.
- Documenta qué integraciones de caja e inventario existen al iniciar. Reusa sus transacciones si están disponibles. Si falta caja, registra el cobro con su referencia y deja explícita la conciliación pendiente. Crear o descargar la constancia no debe duplicar el cobro.

## Segunda entrega después de seleccionar la modalidad fiscal

- Diseña una interfaz de servidor para preparar o firmar el comprobante según la modalidad, enviar con idempotencia, consultar respuestas o tickets y descargar artefactos. Usa un adaptador simulado y uno para la vía fiscal aprobada. Identifica en el código quién firma y quién devuelve la validación.
- Implementa numeración fiscal transaccional por ambiente, emisor y tipo. Separa los secretos de prueba y producción. Usa almacenamiento privado para XML, PDF y respuesta de validación. Agrega envío por correo con reintentos y auditoría separada.
- Integra boletas, facturas y notas vinculadas en el orden que permita probar el proveedor. Implementa baja y tratamiento de rechazos solo cuando estén especificados para esa vía.
- Completa la matriz de aceptación en [SUNAT-ACTIVACION.md](SUNAT-ACTIVACION.md). Producción queda deshabilitada hasta aprobación explícita.

## Pruebas de aceptación

| Caso                                                   | Resultado esperado                                                                        |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| Cobro asociado a visita y descarga repetida            | El saldo cambia una sola vez y el PDF es interno y descargable.                           |
| Dos usuarios confirman en paralelo                     | Se conserva un único efecto por solicitud y no se repiten correlativos.                   |
| Usuario mecánico consulta documentos fiscales          | La base y las rutas impiden ver importes y artefactos.                                    |
| Cliente sin documento tributario requerido             | El borrador identifica el campo y la emisión queda bloqueada.                             |
| Falla de conexión antes o después de recibir respuesta | Se conserva el documento, se consulta el estado y se evita el envío duplicado.            |
| Aceptación, observación y rechazo en pruebas           | La pantalla representa correctamente la respuesta y conserva la evidencia.                |
| Nota o reverso                                         | El original sigue disponible y el ajuste queda relacionado y auditado.                    |
| Configuración incompleta o módulo en prueba            | No se remite ningún comprobante a producción.                                             |
| Vista móvil y escritorio                               | Se puede completar el flujo, corregir errores y descargar documentos con teclado y tacto. |

Ejecuta las comprobaciones habituales del repositorio y añade pruebas SQL de importes y saldos, concurrencia, permisos y auditoría apropiadas para los casos implementados. Usa datos sintéticos en pruebas, capturas, logs y fixtures. Actualiza el estado del PR y [AVANCE.md](AVANCE.md) con lo implementado, lo verificado y lo pendiente.
