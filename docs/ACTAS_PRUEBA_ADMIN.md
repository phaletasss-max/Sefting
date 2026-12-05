# Actas — matriz de aceptación administrativa

Pruebas en PGlite con datos ficticios y los roles reales simulados. No se conectó Supabase de producción. No equivale a una prueba manual con sesión de navegador.

| Caso                                                                         | Evidencia automatizada                  |
| ---------------------------------------------------------------------------- | --------------------------------------- |
| Admin registra vehículo y recepción                                          | actas-revision.test.ts                  |
| Kilometraje menor al registrado                                              | Rechazado                               |
| Revisión incompleta o daño sin descripción                                   | Rechazado                               |
| Dos daños distintos en una zona                                              | Persistidos                             |
| Zona inválida y nota vacía                                                   | Rechazadas                              |
| Caja y mecánico intentan ingresar                                            | Rechazados                              |
| Venta, trabajo y entrega con saldo                                           | Bloqueada hasta cobrar                  |
| Entrega sin conformidad ni nota                                              | Rechazada                               |
| Ingreso y salida con daños diferentes                                        | Revisiones independientes               |
| Retiro sin reparación                                                        | Motivo y conformidad guardados          |
| Acta antigua sin revisión                                                    | Completar una vez; repetición rechazada |
| Consulta de actas por mecánico                                               | Rechazada                               |
| PDF con logo, 30 notas largas y plantillas                                   | Documentos A4 cargables                 |
| Filtros inválidos, rango de fechas y paginación                              | listado-actas.test.ts                   |
| Fotos de ingreso en Storage privado (5 obligatorias, tipo, dueño y vehículo) | evidencias-fotos.test.ts                |

## Revisión manual pendiente

Abrir vista previa con un usuario de prueba autorizado, verificar listado y filtros sobre datos ficticios, marcar daños en las tres vistas, revisar documentos a escala real, comparar fotografías y dibujar firmas en escritorio y celular. La vista previa no debe usarse con clientes reales: falta SQL 31 y conexión de evidencia privada. No se afirma que las fotos ni firmas estén persistidas. Ver SQL_PENDIENTES.md.
