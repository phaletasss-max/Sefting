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

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-26-whatsapp-y-correo-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).
