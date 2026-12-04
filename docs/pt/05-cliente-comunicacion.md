# Zona 5 · Cliente y comunicación

Módulos: aprobación de cotizaciones en línea, portal del cliente y mensajes por WhatsApp y correo.

Esta zona abre una superficie **pública** (sin sesión). Reglas de seguridad para todas sus partes:

- El acceso es por un token aleatorio de al menos 32 bytes, guardado solo como hash en la base, con vencimiento y posibilidad de revocarlo.
- Las funciones públicas son `security definer`, reciben el token y devuelven solo los datos de esa orden. Nunca exponen IDs internos de otros registros.
- Limitar intentos por IP (el proyecto ya usa Turnstile en el sitio público: ver `README.md`).
- No mostrar precios de costo, notas internas ni fotos no autorizadas.
- Test obligatorio: con un token de otra orden, vencido o revocado no se ve nada.

Código relacionado: `src/proxy.ts` (separación entre el sistema y el sitio público), `src/app/(sistema)/sistema/`, `src/lib/sistema/surface.ts`, `scripts/sistema-surface.test.ts`.

---

## PT-24 · Aprobación en línea y cotización adicional

### PT-24.1 ⬜ Cotización adicional

- **Base:** durante el trabajo se crea una cotización adicional enlazada a la OT (la aprobada no se edita). Mientras espera respuesta, la OT pasa a «Esperando aprobación».
- **Test:** la adicional aprobada suma sus líneas a la venta de la OT.
- **Depende de:** PT-03.5, PT-21.2
- **Hecho cuando:** una falla nueva se cotiza aparte y se agrega a la venta al aprobarse.

### PT-24.2 ⬜ Enlace de aprobación

- **Base:** `enlaces_cliente` (token en hash, cotización u OT, vence, revocado). Funciones públicas `ver_cotizacion_publica(token)` y `responder_cotizacion_publica(token, decisión, líneas aprobadas, nombre)`.
- **Interfaz:** página pública `/c/[token]` con la cotización, botones Aprobar y Rechazar, y aprobación parcial por línea; registra nombre, fecha, IP y agente.
- **Test:** las reglas de seguridad de esta zona.
- **Depende de:** PT-24.1
- **Hecho cuando:** el cliente aprueba desde su celular y la OT recibe solo las líneas aprobadas.

---

## PT-25 · Portal del cliente

### PT-25.1 ⬜ Estado de la orden

- **Base:** `ver_orden_publica(token)`: placa, estado, fecha prometida, avance y línea de tiempo resumida (sin nombres del personal si no se autoriza).
- **Interfaz:** página pública `/o/[token]`, sencilla y pensada para celular.
- **Depende de:** PT-21.4
- **Hecho cuando:** el enlace muestra el estado actual de la orden.

### PT-25.2 ⬜ Fotos autorizadas y documentos

- **Interfaz:** en el portal, fotos marcadas como visibles, cotizaciones (con enlace a PT-24), acta de salida y garantía en PDF.
- **Depende de:** PT-25.1, PT-16.1
- **Hecho cuando:** el cliente ve las fotos autorizadas y descarga su acta.

### PT-25.3 ⬜ Vencimiento y revocación

- **Base y pantalla:** el enlace vence a los 30 días de la entrega; el personal lo revoca o regenera desde la visita.
- **Depende de:** PT-25.1
- **Hecho cuando:** un enlace revocado deja de funcionar al instante.

---

## PT-26 · WhatsApp y correo

### PT-26.1 ⬜ Plantillas

- **Base:** `plantillas_mensaje` editables (vehículo recibido, cotización lista, avance, listo para recoger, recordatorio de mantenimiento) con variables `{cliente}`, `{placa}`, `{enlace}`, `{total}`.
- **Interfaz:** edición en Configuración.
- **Depende de:** PT-11.1
- **Hecho cuando:** las 5 plantillas se editan desde la pantalla.

### PT-26.2 ⬜ Envío con enlace wa.me

- **Interfaz:** en la visita, botón por plantilla que abre WhatsApp con el mensaje armado y el enlace al portal; se registra el envío en la línea de tiempo.
- **Depende de:** PT-26.1, PT-25.1
- **Hecho cuando:** desde la visita se envía cada mensaje con un clic.

### PT-26.3 ⬜ Correo

- **Base:** envío por correo con el SMTP ya configurado en Supabase o un proveedor transaccional, con el PDF adjunto o el enlace.
- **Depende de:** PT-26.1
- **Hecho cuando:** la cotización llega por correo con su enlace.

### PT-26.4 ⏸ API de WhatsApp

- **Tarea:** si el negocio contrata WhatsApp Business API, enviar automáticamente los mensajes de estado y los recordatorios (PT-17.2).
- **Depende de:** decisión del negocio
- **Hecho cuando:** el aviso de «listo para recoger» se envía solo al pasar a Terminado.
