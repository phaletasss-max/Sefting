# PT-25 · Portal del cliente

| | |
|---|---|
| Estado | ⬜ pendiente |
| Prioridad | Fase 4 · Cliente y comunicación |
| Zona | Zona 5 · Cliente y comunicación |
| Partes | 3 |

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

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-25-portal-del-cliente-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).
