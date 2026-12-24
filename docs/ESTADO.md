# Estado de Sefting ERP (demo)

Corte: 2026-12-19 · Rama única: `main` · Demo: https://sefting.vercel.app (panel en `/sistema`) · Base: Supabase `gbbresklybitqiirzrdn`

Este documento reemplaza a los cortes anteriores de avance. El detalle de cada parte sigue en [pt/README.md](pt/README.md).

## Dónde está todo

| Pieza         | Estado                                                                                                                                                                                  |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Código        | Una sola rama, `main`. Las ramas antiguas están archivadas como tags `archivo/*` y no se retoman.                                                                                       |
| Base de datos | 174 migraciones aplicadas, confirmado con el diagnóstico en Supabase el 2026-12-19. `main` tiene 179: faltan 5, en 3 paquetes (contabilidad, reportes programados y correo de documentos). El responsable las aplicará otro día. El plan Free no incluye respaldos. El historial productivo conserva 13 registros adicionales de ramas archivadas; no son migraciones activas de `main`. La línea abandonada de Codex quedó guardada en `archivo_codex`, sin acceso desde la API. |
| Coherencia    | Las 235 funciones RPC y las 68 tablas o vistas que llama el frontend existen en producción, y también los 4 buckets de Storage.                                                         |
| Demo          | `sefting.vercel.app` sirve `main`. Sin errores de ejecución en las últimas 24 h. 

### Trabajo técnico posterior al corte

- Auditoría de los PT (2026-12-24): se crearon PT-39 a PT-46 con lo que el estándar pide y ningún PT cubría; ya está programada la 39.2 (elegir propietario entre todos los clientes). Total: 46 PT y 167 partes, 72 cerradas, 55 en curso, 29 pendientes y 11 en espera. Lo que falta de la Fase 6 quedó detallado en PT-34, 36, 37 y 38, con su orden en [pt/README.md](pt/README.md).
- PT-34.2 y 34.3 (2026-12-24): estado de cuenta, actas y orden de compra por correo, y bandeja de correos enviados. Necesitan `aplicar-produccion-correo-documentos.sql` (1 migración, **pendiente de aplicar**, después de reportes programados) y Gmail conectado.
- PT-35, 36.1, 36.3, 37.1, 37.5 y 38.1 (2026-12-23): centro de reportes, «Por hacer», factura XML y flujo de caja funcionan sin SQL. Los reportes programados por correo necesitan `aplicar-produccion-reportes-programados.sql` (1 migración, **pendiente de aplicar**, después de contabilidad) y Gmail conectado.
- PT-34.1 (2026-12-23): envío de cotizaciones y comprobantes por Gmail, sin SQL. Falta autorizar la cuenta y cargar las variables en Vercel ([pt/PT-34-gmail-y-mensajes.md](pt/PT-34-gmail-y-mensajes.md)). Planes nuevos PT-34 a PT-38 en [pt/README.md](pt/README.md).
- PT-33 (2026-12-23): contabilidad completa en código con `aplicar-produccion-contabilidad.sql` (3 migraciones) **pendiente de aplicar**. Detalle y puntos por confirmar con el contador en [pt/PT-33-contabilidad.md](pt/PT-33-contabilidad.md).
- PT-20: la pantalla de historial de firmas consulta en una sola RPC el estado de archivo de hasta 50 firmas, en lugar de lanzar una consulta por cada firma. La RPC devuelve únicamente metadatos; los bytes PDF siguen protegidos por la ruta individual autenticada.
- La migración y el paquete SQL de producción están en `main`, con prueba PGlite de metadatos vacíos, archivo confirmado y denegación al rol mecánico. No se aplican a producción sin autorización explícita.
- Este cambio mejora el rendimiento y cobertura de pruebas; no modifica por sí mismo el porcentaje global de frontend/backend hasta validar el ciclo completo en producción.
                                                                                                       |
| CI            | Verde en `main` (tipos, lint, build y 283 pruebas sobre PostgreSQL).                                                                                                                    |

## Avance

Se cuentan 111 partes de trabajo (PT). Una parte vale 1 si está hecha, 0,5 si está a medias y 0 si no empezó. «Construido» significa que el código existe en `main` y su SQL está aplicado. «Cerrado» significa que además pasó su criterio de «Hecho cuando», que casi siempre pide una prueba con el cliente, el contador o el proveedor.

| Medida                                                      |      Partes |        % |
| ----------------------------------------------------------- | ----------: | -------: |
| **Backend construido** (SQL, funciones, permisos y pruebas) | 102,5 / 111 | **92 %** |
| **Frontend construido** (pantallas, PDF y exportaciones)    | 101,5 / 111 | **91 %** |
| **Cerrado formalmente** (aceptado según su criterio)        |    72 / 111 | **65 %** |

La diferencia entre construido y cerrado no es código por escribir: son aceptaciones, decisiones del negocio y credenciales. Las partes sin construir son las que esperan un proveedor o una decisión: NC parcial (09.3), comunicación de baja (14.2), crédito con cuotas, cobranza y castigo (19.1–19.3), WhatsApp API (26.4) y respaldo real (18.2).

## El flujo del taller (requisito del negocio)

Diagnóstico y solicitud → cotización desglosada → autorización del cliente → acta de ingreso breve → ejecución por línea → venta y comprobante → conformidad con las mismas líneas de la venta, sin precios, con recomendaciones y firmas.

|   # | Paso                                                           | Construido | Cómo se ve en la demo                                                                       |
| --: | -------------------------------------------------------------- | :--------: | ------------------------------------------------------------------------------------------- |
|   1 | Cliente y vehículo                                             |     ✅     | Funciona                                                                                    |
|   2 | Recepción para revisar (km, combustible, motivo y fallas)      |     ✅     | Funciona. «Registrar recepción» crea la recepción preliminar, que no es acta ni se firma.                     |
|   3 | Diagnóstico del mecánico                                       |     ✅     | Necesita un usuario mecánico                                                                |
|   4 | Cotización por líneas, PDF y vigencia                          |     ✅     | Funciona                                                                                    |
|   5 | Aprobación: en el panel o por enlace del cliente               |     ✅     | En el panel funciona; el enlace necesita la clave de servicio y `SEFTING_ENLACES_CLIENTE=1` |
|   6 | Acta de ingreso tras autorizar: revisión, daños y firma         |     ✅     | Funciona                                                                                    |
|   7 | Orden de trabajo: tareas, cronómetro, repuestos y fotos        |     ✅     | Necesita un usuario mecánico                                                                |
|   8 | Control de calidad                                             |     ✅     | Funciona                                                                                    |
|   9 | Revisión de ejecución por línea (diferidos con motivo) y venta |     ✅     | Funciona. Los adicionales consolidados están detrás del interruptor apagado.                |
|  10 | Cobro en caja o banco                                          |     ✅     | Necesita abrir turno de caja                                                                |
|  11 | Comprobante: nota de venta interna, boleta o factura           |     🟨     | La nota interna funciona; boleta y factura esperan al proveedor PSE/OSE                     |
|  12 | Acta de salida con las líneas vendidas y firma                 |     ✅     | Funciona. La copia histórica por firma necesita la clave de servicio.                       |
|  13 | Historial, portal del cliente y recordatorios                  |     ✅     | Historial funciona; el portal necesita la clave de servicio                                 |

## Lo que se requiere

### Del responsable del proyecto (configuración, una vez)

1. ✅ **Rama de producción en Vercel:** comprobado el 2026-12-19, producción sigue `main` y cada push se publica solo.
2. **Vercel → Environment Variables (Production):** agregar `SUPABASE_SERVICE_ROLE_KEY` como variable sensible. Sin ella no funcionan: crear usuarios y contraseñas temporales, portal del cliente, enlaces de aprobación, correo, archivo de firmas y facturación electrónica. Agregar también `CRON_SECRET` (aleatorio, 32 caracteres o más) para las tareas diarias. Comprobado el 2026-12-19: la clave de servicio está cargada, pero el servidor no la puede usar (la petición falla antes de salir): hay que volver a copiarla; falta `CRON_SECRET`. Los enlaces de aprobación necesitan además `SEFTING_ENLACES_CLIENTE=1` y `SEFTING_CLIENTE_ORIGIN` con un dominio público separado.
3. **Usuarios de prueba por rol:** hoy solo existe el administrador. Con la clave anterior, desde Seguridad → Crear usuario: vendedor, mecánico, caja y almacén.
4. **Revocar** el token personal de Supabase que se usó para aplicar el SQL.

### Del negocio (decisiones)

| Tema                    | Decisión pendiente                                                                                       | Bloquea                                 |
| ----------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Facturación electrónica | Opcional desde el modo manual (PT-14.5): elegir el proveedor PSE/OSE y entregar URL y token de pruebas                                            | 14.1–14.4, 09.3 y boleta/factura reales |
| Contabilidad            | Que el contador confirme el formato 12.1 o 13.1 y apruebe un mes exportado                               | 07.3                                    |
| Crédito                 | Límite por cliente, cuotas, mora y castigo, si se van a usar                                             | 19.1–19.3                               |
| Mensajería              | Si se contrata WhatsApp Business API y qué proveedor de correo y remitente se usan                       | 26.3 y 26.4                             |
| Interruptores           | Encender en la demo los adicionales consolidados y las devoluciones parciales (hoy apagados a propósito) | 24.1 y 09.2 en pantalla                 |
| Respaldo                | Plan de Supabase con respaldo diario y una restauración de prueba                                        | 18.2                                    |

### Aceptaciones que cierran partes ya construidas

Una persona del taller recorre la ruta con el manual ([manual/](manual/)) y anota fecha, rol, resultado y captura privada. Cada recorrido aprobado cierra su parte: PDF de cotización en A4 (03.6), conteo con lector (06.3), recepción parcial y devolución a proveedor (08.2 y 08.3), sedes y bahías (11.2), usuarios sin correo (11.5), reportes (13.3), plantillas y wa.me (26.1 y 26.2), historial del cliente (27.2), descuentos (29.1 y 29.2), PWA y modo sin conexión en Android (30.1 y 30.2).

## Siguiente PT de desarrollo

En orden, todo dentro del flujo y sin depender de terceros:

1. ✅ **Recepción preliminar antes de autorizar (PT-20/21), 2026-12-16.** SQL aplicado en producción el 2026-12-19. Separar la recepción del paso 2 de la emisión del acta de ingreso (paso 6): el acta registra cuándo se revisó y firmó, y el PDF muestra «Recepción» y «Acta emitida» con sus horas reales y la hora de aprobación de la cotización. Así nunca presenta una aprobación posterior como anterior al ingreso. El retiro sin trabajo sigue cerrando sin acta de ingreso firmada.
2. ✅ **Acta firmada inmutable (PT-20), 2026-12-16.** SQL aplicado en producción el 2026-12-19. Guardar los bytes exactos del PDF que vio el cliente al firmar, con su huella SHA-256, en lugar de reconstruirlo después.
3. **Comunicación de baja y NC parcial (PT-14.2 y PT-09.3)** contra el adaptador simulado, listas para conectar cuando se elija el proveedor.
