# PT-34 · Gmail y mensajes automáticos

|           |                         |
| --------- | ----------------------- |
| Estado    | 🟨 en curso             |
| Prioridad | Fase 6 · Automatización |
| Partes    | 5                       |

Índice y orden de trabajo: [README.md](README.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

- Transporte: `src/lib/sistema/gmail.ts` (API de Gmail) y `correo-cotizacion.ts` (elige Gmail, Resend o simulado). Pantalla: Configuración → Correo (Gmail).
- La base ya reserva y registra cada envío de cotización y comprobante (`20261211160000_correo_cotizacion`, `20261218150000_correo_comprobante`): nunca reintenta solo un resultado incierto.
- Plantillas y registro de mensajes: `plantillas_mensaje`, `mensajes_cliente` (PT-26). WhatsApp sigue por enlace wa.me; su API oficial es PT-26.4.
- Límite de una cuenta personal: unos 500 correos al día, y Google puede cambiarlo ([fuente](https://support.google.com/mail/community-guide/479162850)). No sirve para publicidad masiva.
- El permiso `gmail.send` solo envía ([permisos](https://developers.google.com/workspace/gmail/api/auth/scopes)). Con la aplicación de Google en modo de prueba, la conexión caduca a los 7 días ([fuente](https://developers.google.com/identity/protocols/oauth2)): hay que pasarla a producción.

## Partes

### PT-34.1 🟨 Conectar el Gmail del negocio

- **Qué hace:** envía cotizaciones y comprobantes en PDF desde el Gmail del negocio, con asistente de conexión (`npm run gmail:conectar`), estado y correo de prueba.
- **Supabase:** no necesita cambios.
- **Depende de:** PT-26.3
- **Hecho cuando:** una cotización real llega desde el Gmail del negocio.
- **Avance:** 2026-12-23: código y pruebas (`scripts/gmail.test.ts`) listos con un Google simulado. Falta que el responsable autorice la cuenta y cargue las variables en Vercel.

### PT-34.2 🟨 Más documentos por correo

- **Qué hace:** botón «Enviar por correo» en estado de cuenta, actas de ingreso y salida, y orden de compra al proveedor.
- **Supabase:** migración nueva. Registro de envíos común, con el mismo patrón de reserva.
- **Depende de:** PT-34.1
- **Hecho cuando:** cada documento se envía desde su pantalla y queda en el historial.

### PT-34.3 🟨 Bandeja de correos enviados

- **Qué hace:** lista con filtros de qué se envió, a quién, quién lo pidió y su estado; permite resolver los inciertos después de mirar Enviados.
- **Supabase:** migración nueva.
- **Depende de:** PT-34.2
- **Hecho cuando:** el administrador encuentra cualquier envío y ninguno queda incierto sin revisar.

### PT-34.4 ⬜ Avisos automáticos al cliente

- **Qué hace:** una vez al día envía recordatorios de mantenimiento, SOAT o revisión técnica por vencer, cotización por vencer y saldo pendiente. Nace apagado y no repite un aviso.
- **Supabase:** migración nueva. Cola diaria, interruptor por tipo de aviso y consentimiento en la ficha del cliente.
- **Depende de:** PT-34.3, PT-17.2
- **Hecho cuando:** un cliente con consentimiento recibe un solo recordatorio y puede pedir no recibir más.

### PT-34.5 ⏸ Leer facturas que llegan por Gmail

- **Qué hace:** buscar XML y PDF de proveedores en el buzón y proponer la compra. Leer correos exige un permiso restringido y una revisión más estricta de Google; mientras tanto se sube el XML a mano (PT-37.1).
- **Supabase:** migración nueva.
- **Depende de:** PT-37.1 y decisión del negocio
- **Hecho cuando:** una factura recibida aparece como compra por confirmar.

## Construido el 2026-12-24

- **34.2:** «Enviar por correo» en el estado de cuenta, en las actas y en la orden de compra (`correo-documento.tsx` y `correo-documento-actions.ts`). Envía el mismo PDF que se descarga, al correo registrado. Hasta 3 veces al día por documento y nunca dos a la vez. No se envía una recepción preliminar ni una orden sin aprobar. La orden de compra la envía solo administración, que registra el correo del proveedor en la misma pantalla.
- **34.3:** `/sistema/configuracion/correo/enviados`, solo administración. Reúne cotizaciones, comprobantes, documentos y reportes. Un envío sin confirmación, o que quedó a medias más de 10 minutos, se revisa a mano: si no salió, se puede enviar otra vez. También aparece en «Por hacer». Los envíos anteriores a esta migración no guardaron su destinatario.
- Migración `20261224100000_correo_documentos`, **sin aplicar**: paquete `supabase/aplicar-produccion-correo-documentos.sql`. Hasta aplicarla, el botón no aparece y la bandeja dice «Por activar».
- **Falta para cerrar:** aplicar el SQL, conectar Gmail y enviar un documento real de cada tipo. Probado con la base local y un proveedor simulado; las pantallas no se revisaron con datos.

## Al terminar este PT

Cuando todas sus partes estén ✅, renombra el archivo con `-listo.md` mediante `git mv`, cambia su estado y actualiza la tabla de [README.md](README.md).
