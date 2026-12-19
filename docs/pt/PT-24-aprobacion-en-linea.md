# PT-24 · Aprobación en línea y cotización adicional

| | |
|---|---|
| Estado | 🟨 en curso |
| Prioridad | Fase 4 · Cliente y comunicación |
| Zona | Zona 5 · Cliente y comunicación |
| Partes | 2 |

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

### PT-24.1 🟨 Cotización adicional

- **Base:** durante el trabajo se crea una cotización adicional enlazada a la OT (la aprobada no se edita). Mientras espera respuesta, la OT pasa a «Esperando aprobación».
- **Test:** la adicional aprobada suma sus líneas a la venta de la OT.
- **Depende de:** PT-03.5, PT-21.2
- **Hecho cuando:** una falla nueva se cotiza aparte y se agrega a la venta al aprobarse.

**Avance:** conciliación comercial en la visita con la cotización aprobada y los consumos netos reales de la OT; agrupa por producto y unidad exactos, distingue consumos adicionales, devoluciones y líneas sin vínculo. No convierte diferencias automáticamente en ventas ni modifica la aprobación. Tests en scripts/conciliacion-orden.test.ts. Falta persistencia y autorización de adicionales y conversión atómica por línea.

**Segundo avance:** núcleo de consolidación de versiones aprobadas y adicionales relacionadas a la misma OT, con decisión explícita por línea completa, conciliación de importes en centavos, exclusión de diferidas y rechazo de duplicados, estados pendientes y relaciones cruzadas. Revisión previa en visita real para administración/ventas sin venta vigente; no guarda ni modifica registros. Cantidades parciales requieren nuevo desglose autorizado, no se prorratea descuento sin política acordada. Falta persistencia y conversión atómica; no cerrar PT.

### PT-24.2 🟨 Enlace de aprobación

- **Base:** `enlaces_cliente` (token en hash, cotización u OT, vence, revocado). Funciones públicas `ver_cotizacion_publica(token)` y `responder_cotizacion_publica(token, decisión, líneas aprobadas, nombre)`.
- **Interfaz:** página pública `/c/[token]` con la cotización, botones Aprobar y Rechazar, y aprobación parcial por línea; registra nombre, fecha, IP y agente.
- **Test:** las reglas de seguridad de esta zona.
- **Depende de:** PT-24.1
- **Hecho cuando:** el cliente aprueba desde su celular y la OT recibe solo las líneas aprobadas.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-24-aprobacion-en-linea-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).

### Tercer avance PT-24.1 — Borrador adicional persistente

Editor comercial reutilizado para guardar adicionales por OT, con referencia y revisión de la principal, validación de catálogo e importes de BD, historial y reintento idempotente. Solo admin/ventas y OT en reparación/esperando repuestos, con principal aprobada y sin venta. Los borradores son privados y no se incorporan a cotizaciones_erp ni alteran trabajo, reservas, aprobación ni venta. Pendiente transición a envío/aprobación, autorización de descuentos sobre adicionales, espera de aprobación, conversión consolidada por líneas y recorrido autenticado. CI pendiente.

### Envío y respuesta documentada

Candidato: admin revisa y envía cualquier adicional; pausa la OT en Esperando aprobación; ventas/admin registran respuesta presencial por líneas con nombre y evidencia. Una propuesta enviada a la vez, control de vigencia y revisión principal, rechazo, restauración del estado previo y auditoría. El RPC antiguo de venta no puede omitir adicionales enviados/aprobados. No es firma electrónica ni autoriza stock/consumo; falta conversión consolidada y acceso público seguro. Pendiente CI.

### Conciliación consolidada de alcance

RPC y pantalla con líneas originales y adicionales aceptadas/rechazadas, total exacto e identificación documento/línea, consumos netos por producto y unidad sin costos. No certifica ejecución ni genera venta; no asigna consumos ambiguos automáticamente. Envío de adicionales deshabilitado por defecto mediante control privado hasta que exista conversión consolidada; permite preparar borradores. Fixture amplía prueba con aprobación parcial y total autorizado, permisos y control apagado. Pendiente CI y conversión transaccional.

### Conversión consolidada: servicios

Candidato transaccional en PEN, solo servicios con IGV y precio unitario representables exactamente en el esquema de venta vigente, sin consumos de repuestos. Admin confirma cada línea realizada/diferida después del control de calidad; excluye las rechazadas, conserva documento y línea origen, bloquea duplicados, registra venta y cambio de estado principal en una transacción. Prueba ampliada hasta cobro. Control privado apagado por defecto; no activar hasta cubrir repuestos, redondeos no representables, reversión, CPE y aceptación manual. No se cierra PT-24.1 todavía.

### Conversión consolidada: repuestos

Candidato: productos de líneas realizadas con consumo neto exacto, una línea por producto, respeto de vínculos a la principal, costo neto por producto incluyendo devoluciones y recálculo de kardex. No crea una segunda salida de stock. Bloquea cambios de consumo después de cierre y guarda snapshot histórico. Los casos ambiguos, cantidades parciales, importes no representables y moneda/fiscal/reversión quedan pendientes. Prueba integral de adicional con consumo y devolución, costo y venta. Control sigue apagado; CI y aceptación manual pendientes.

### PT-24.2 — Núcleo de enlaces de cliente

Candidato: huella SHA-256, rotación y revocación, vencimiento hasta 72 h limitado por la propuesta, respuesta única por línea, actor externo diferenciado del empleado, IP y agente en evidencia privada. Lectura/respuesta solo service_role vía servidor público; ninguna función de consulta con token está habilitada a anon/authenticated. Límite de 20 intentos/minuto/IP compartido. Pendiente ruta pública, emisión aleatoria de 32 bytes en servidor, IP de confianza, política de retención y limpieza, CI y prueba desde móvil. Control de adicionales sigue deshabilitado. CI 47922791849 validó 225 pruebas del cierre comercial anterior.

### Interfaz de aprobación pública

Candidato: `/c/[token]` solo en landing, emisión de 32 bytes aleatorios en server action, hash SHA-256, renovación/revocación, dominio HTTPS explícito, selección por líneas y confirmación, no-store/no-referrer/noindex. RPC con service_role exclusivamente en servidor. Se requiere SEFTING_ENLACES_CLIENTE=1 y SEFTING_CLIENTE_ORIGIN en ambos entornos, Vercel directo con cabecera confiable x-vercel-forwarded-for y control SQL de adicionales. No activar por defecto. Pendientes CI, verificación en preview aislada, limpieza periódica de intentos, retención de evidencia y aceptación de privacidad. No es firma digital certificada.

**Corte técnico PT-24.1:** CI 47922791849 aprobada (225/225), incluida conversión de servicios y repuestos; se contabiliza el criterio principal técnicamente implementado, no cierre oficial. Los límites de alcance y el interruptor apagado siguen vigentes.

## Interruptor en pantalla (2026-12-18)

El envío de adicionales (`privado.control_adicionales_ot`) ya no requiere SQL: Configuración → **Interruptores operativos** lo habilita o deshabilita el administrador con motivo, con historial inmutable (migración `20261218100000`, aplicada en producción el 2026-12-19; prueba `interruptores-operativos`). Sigue pendiente la revisión manual con una OT de prueba antes de habilitarlo.

## Limpieza de intentos (2026-12-18)

`public.limpiar_intentos_enlace_servicio()` (migración `20261218140000`, aplicada en producción el 2026-12-19, solo clave de servicio) borra los contadores de `privado.intentos_enlace_cliente` con más de una hora: son técnicos, solo sirven al límite de 20 intentos por minuto. La llama `/api/cron/limpieza` con `CRON_SECRET`; su programación en Vercel queda para la etapa de configuración. Prueba `scripts/limpieza-intentos-enlace.test.ts`. La evidencia de las respuestas (nombre, IP, agente) **no** se borra: su plazo de conservación queda como decisión del negocio.
