# PT-26 · WhatsApp y correo

| | |
|---|---|
| Estado | 🟨 en curso |
| Prioridad | Fase 4 · Cliente y comunicación |
| Zona | Zona 5 · Cliente y comunicación |
| Partes | 4 |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

Módulos: aprobación de cotizaciones en línea, portal del cliente y mensajes por WhatsApp y correo.

Esta zona abre una superficie **pública** (sin sesión). Reglas de seguridad para todas sus partes:

- El acceso es por un token aleatorio de al menos 32 bytes, guardado solo como hash en la base, con vencimiento y posibilidad de revocarlo.
- Las funciones públicas son `security definer`, reciben el token y devuelven solo los datos de esa orden. Nunca exponen IDs internos de otros registros.
- Limitar intentos por IP (el proyecto ya usa Turnstile en el sitio público: ver `README.md`).
- No mostrar precios de costo, notas internas ni fotos no autorizadas.
- Test obligatorio: con un token de otra orden, vencido o revocado no se ve nada.

Código relacionado: `src/proxy.ts` (separación entre el sistema y el sitio público), `src/app/(sistema)/sistema/`, `src/lib/sistema/surface.ts`, `scripts/sistema-surface.test.ts`.

## Partes

### PT-26.1 🟨 Plantillas

- **Base:** `plantillas_mensaje` editables (vehículo recibido, cotización lista, avance, listo para recoger, recordatorio de mantenimiento) con variables `{cliente}`, `{placa}`, `{enlace}`, `{total}`.
- **Interfaz:** edición en Configuración.
- **Depende de:** PT-11.1
- **Hecho cuando:** las 5 plantillas se editan desde la pantalla.
- **Avance 2026-12-07:** migración `20261207103000_plantillas_mensaje` (`plantillas_mensaje` con las 5 claves fijas y textos iniciales; `guardar_plantilla_mensaje` solo admin, rechaza variables distintas de `{cliente}`, `{placa}`, `{enlace}`, `{total}`; auditoría). Pantalla Configuración → Plantillas de mensaje con vista previa. `src/lib/sistema/plantillas.ts` arma el mensaje (una variable sin dato se omite) y el enlace wa.me. Test `plantillas-mensaje`. Paquete `aplicar-produccion-plantillas-mensaje.sql`. Pendiente recorrido autenticado.

### PT-26.2 🟨 Envío con enlace wa.me

- **Interfaz:** en la visita, botón por plantilla que abre WhatsApp con el mensaje armado y el enlace al portal; se registra el envío en la línea de tiempo.
- **Depende de:** PT-26.1, PT-25.1
- **Hecho cuando:** desde la visita se envía cada mensaje con un clic.
- **Avance 2026-12-07:** migración `20261207103300_mensajes_cliente` (`mensajes_cliente`: cliente, orden o mantenimiento, plantilla, canal, quién y cuándo; sin el texto, porque puede llevar el enlace del portal; sin update ni delete) y `registrar_mensaje_orden_erp` (admin y ventas; deja «Mensaje «…» enviado por WhatsApp» en la línea de tiempo). En la visita, la sección «Portal y mensajes al cliente» tiene un botón por plantilla que abre wa.me con el texto armado (cliente, placa, total de la cotización aprobada y el enlace del portal si se acaba de generar: el token solo se conoce al emitirlo) y registra el envío. Sin WhatsApp en la ficha, indica dónde agregarlo. Test `mensajes-cliente`. Paquete `aplicar-produccion-mensajes-recordatorios.sql`. Pendiente recorrido autenticado y prueba en un celular.

### PT-26.3 🟨 Correo

- **Base:** envío por correo con el SMTP ya configurado en Supabase o un proveedor transaccional, con el PDF adjunto o el enlace.
- **Depende de:** PT-26.1
- **Hecho cuando:** la cotización llega por correo con su enlace.

### PT-26.4 ⏸ API de WhatsApp

- **Tarea:** si el negocio contrata WhatsApp Business API, enviar automáticamente los mensajes de estado y los recordatorios (PT-17.2).
- **Depende de:** decisión del negocio
- **Hecho cuando:** el aviso de «listo para recoger» se envía solo al pasar a Terminado.

El envío con el Gmail del negocio y los avisos automáticos por correo continúan en [PT-34](PT-34-gmail-y-mensajes.md).

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-26-whatsapp-y-correo-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).

## Corrección de trazabilidad (2026-12-10)

El enlace `wa.me` solo permite registrar un intento de apertura, no un envío confirmado. La migración `20261210102500_trazabilidad_mensajes` añade `estado_envio = no_confirmado` a los registros manuales e históricos, corrige el texto de los nuevos eventos y reserva el correo para una integración real. No modifica los eventos antiguos: sus textos de «enviado» no son evidencia de entrega. Pendiente CI y aceptación autenticada; PT-26.2 permanece abierto.

## PT-26.3 — Candidato de correo transaccional (2026-12-11)

Proveedor opcional Resend (decisión técnica provisional, negocio debe aprobarlo). POST /emails con PDF generado por el mismo render autenticado, dirección registrada confirmada expresamente, versión enviada vigente en PEN, sin enlaces de portal ni texto/token persistido. Admin con sesión válida; reserva única por versión mediante RPC exclusivo service_role, comprobación de revisión y correo en SQL, SHA-256 del PDF y resultado proveedor. Aceptado no significa entregado; incierto o reservado bloquea reenvío automático, conciliar manualmente. Sin envíos reales en tests: transporte inyectado. Configuración `SEFTING_CORREO_HABILITADO=0` por defecto, `SEFTING_CORREO_FROM` y `SEFTING_CORREO_API_KEY` en servidor. Pendientes CI, revisión de privacidad y dominio remitente, aprobación del proveedor, recorrido autenticado con destinatario ficticio autorizado y recepción real de PDF. No cerrar PT ni activar producción. API: https://resend.com/features/email-api y https://resend.com/changelog/idempotency-keys.

## PT-26.3 — Modo simulado y copia de archivo (2026-12-18)

- `SEFTING_CORREO_MODO=simulado` (con `SEFTING_CORREO_HABILITADO=1` y `SEFTING_CORREO_FROM`): el botón «Enviar PDF por correo» verifica versión, contacto, plantilla y PDF, y responde qué se enviaría, sin clave del proveedor, sin reservar el intento y sin llamar a ningún servicio. Sirve para revisar la pantalla antes de contratar el proveedor.
- `SEFTING_CORREO_COPIA`: buzón de archivo en copia oculta de cada envío real (el Gmail que designe el negocio para guardar cotizaciones y, más adelante, facturas). Si el valor no es un correo válido, el correo queda deshabilitado.
- Pruebas en `scripts/correo-cotizacion.test.ts`. Pendiente: designar el buzón, elegir y aprobar el proveedor (hoy Resend), el dominio remitente y la prueba de recepción real.

## PT-26.3 — Comprobante por correo (2026-12-18)

En la venta con boleta o factura aceptada, admin y caja tienen **Enviar por correo**: adjunta el PDF A4 del comprobante (el mismo de la descarga, `generarPdfVenta`) al correo registrado del receptor (el único cliente con el mismo DNI o RUC del comprobante; no el dueño del vehículo, que puede ser otro) y lo copia en oculto al buzón de `SEFTING_CORREO_COPIA`, el Gmail de archivo de facturas que designe el negocio. Hasta 3 envíos por comprobante, nunca dos a la vez; el resultado incierto no se reintenta solo. Con `SEFTING_CORREO_MODO=simulado` responde qué se enviaría sin enviar nada. Migración `20261218150000` (aplicada en producción el 2026-12-19), prueba `scripts/correo-comprobante.test.ts`.
