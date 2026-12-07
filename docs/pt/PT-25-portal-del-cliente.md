# PT-25 · Portal del cliente

| | |
|---|---|
| Estado | 🟨 en curso |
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

### PT-25.1 🟨 Estado de la orden

- **Base:** `ver_orden_publica(token)`: placa, estado, fecha prometida, avance y línea de tiempo resumida (sin nombres del personal si no se autoriza).
- **Interfaz:** página pública `/o/[token]`, sencilla y pensada para celular.
- **Depende de:** PT-21.4
- **Hecho cuando:** el enlace muestra el estado actual de la orden.
- **Avance 2026-12-07:** migración `20261207103100_portal_orden_cliente`: `privado.enlaces_portal` (huella SHA-256, un enlace activo por orden), `emitir_enlace_portal_erp` (admin y ventas; regenerar revoca el anterior; queda en la línea de tiempo) y `ver_orden_publica(huella, ip)` solo para `service_role`, con el límite por IP de PT-24.2. Devuelve placa, vehículo, código, estado, fecha prometida, avance de tareas y estados/actas con fecha; sin IDs, importes, notas, detalle de cambios ni nombres del personal. Página `/o/[token]` (misma activación que `/c/`: `SEFTING_ENLACES_CLIENTE=1` y `SEFTING_CLIENTE_ORIGIN`; cabeceras no-store/no-referrer/noindex). Sección «Portal del cliente» en la visita. Test `portal-orden-cliente` (otra orden, vencido, revocado, roles y anon). Pendiente recorrido en celular contra un Supabase de pruebas.

### PT-25.2 🟨 Fotos autorizadas y documentos

- **Interfaz:** en el portal, fotos marcadas como visibles, cotizaciones (con enlace a PT-24), acta de salida y garantía en PDF.
- **Depende de:** PT-25.1, PT-16.1
- **Hecho cuando:** el cliente ve las fotos autorizadas y descarga su acta.
- **Avance 2026-12-07:** migración `20261207103500_portal_documentos_cliente`: `documentos_orden_publica(huella, ip)` devuelve al servidor las fotos vigentes marcadas «visible al cliente» (hasta 24, sin la nota interna), las cotizaciones enviadas de la visita (última versión que no es borrador: código, estado, total y vigencia) y qué actas existen; `acta_orden_publica(huella, ip, tipo)` devuelve los datos del acta de ingreso o de salida con la garantía, con el documento enmascarado (`*****912`), sin teléfono y sin nombres del personal. Las dos usan el mismo enlace, vencimiento y límite por IP de PT-25.1/25.3 y solo las ejecuta `service_role`. La página `/o/[token]` muestra las fotos reducidas dentro de la propia página (el navegador nunca recibe la ruta ni una URL de Storage) y la lista de documentos; `/o/[token]/acta/[tipo]` genera el PDF en formato detallado, sin firmas ni fotos incrustadas. La aprobación de cotizaciones sigue por el enlace de PT-24.2 (el token no se puede reconstruir desde la base). Test `portal-documentos-cliente` (foto oculta, anulada y de otra orden; borradores; enmascarado; PDF; revocado; anon). Paquete `aplicar-produccion-portal-documentos.sql`. Pendiente recorrido en celular contra un Supabase de pruebas.

### PT-25.3 🟨 Vencimiento y revocación

- **Base y pantalla:** el enlace vence a los 30 días de la entrega; el personal lo revoca o regenera desde la visita.
- **Depende de:** PT-25.1
- **Hecho cuando:** un enlace revocado deja de funcionar al instante.
- **Avance 2026-12-07:** migración `20261207103200_portal_vencimiento_revocacion`: el enlace vence 30 días después de la entrega o a los 90 días de emitido, lo que ocurra primero (`privado.vence_enlace_portal`, evaluada en cada lectura); `revocar_enlace_portal_erp` y `enlace_portal_erp` (estado sin huella) para admin y ventas. La visita muestra si hay enlace activo y hasta cuándo, con Regenerar y Revocar. Probado en `portal-orden-cliente`. Paquete `aplicar-produccion-portal-cliente.sql` (incluye PT-25.1). Pendiente recorrido autenticado.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-25-portal-del-cliente-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).
