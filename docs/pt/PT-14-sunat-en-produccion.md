# PT-14 · SUNAT en producción

|           |                                      |
| --------- | ------------------------------------ |
| Estado    | 🟨 en curso; homologación pendiente  |
| Prioridad | Fase 5 · Administración y plataforma |
| Zona      | Zona 4 · Caja y facturación          |
| Partes    | 6                                    |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

Módulos: caja, cobros, crédito y comprobantes SUNAT.

Código actual de la zona:

- Base: `20261203000700_caja_erp.sql` (turnos y movimientos), `20261203001000_caja_pagos_proveedor.sql`, `20261203000400_ventas_taller.sql` (`registrar_cobro_taller`, medios efectivo, tarjeta, transferencia y billetera), `20261203001400_cpe_ventas.sql`, `20261203001700_documentos_venta.sql`, `20261203001800_respuesta_cpe.sql`, `20261203002000_notas_credito.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/caja/`, `facturacion/`, `ventas/`.
- Lógica: `src/lib/sistema/cpe/` (adaptador PSE/OSE con modo simulado), `src/lib/sistema/documentos-venta/` (PDF A4 y ticket).
- Tests: `scripts/caja-erp.test.ts`, `cpe-pse.test.ts`, `documentos-venta.test.ts`.
- Guía SUNAT: `docs/SUNAT-ACTIVACION.md`, `docs/FACTURACION-SEFTING.md`.

## Adelanto de integración

La visita y facturación muestran el estado del CPE de la venta vigente, con enlace al flujo de emisión existente. Se distingue ambiente de pruebas, rechazo, resultado incierto y producción. Se evita crear borradores internos duplicados cuando hay venta vigente o consulta fallida. No habilita emisión real ni acredita homologación; PT-14.1 a .4 permanecen pendientes.

**Avance 2026-12-08:** la guía de conexión, el estado y «Probar conexión» están en Configuración → Facturación electrónica (PT-11.6). La factura al crédito envía `condiciones_de_pago`, `fecha_de_vencimiento` y `venta_al_credito` (PT-09.4). Al homologar el proveedor (PT-14.1) hay que confirmar esos campos y la detracción de servicios de reparación de más de S/ 700, que el sistema aún no emite.

## Partes

### PT-14.1 ⬜ Homologar el proveedor

- **Tarea:** elegir el PSE/OSE, configurar URL y token en Vercel (nunca en el código), y pasar las pruebas del proveedor con boleta, factura y NC. Ajustar el adaptador de `src/lib/sistema/cpe/` a sus respuestas reales.
- **Depende de:** decisión del negocio sobre el proveedor ⏸
- **Hecho cuando:** una factura real queda aceptada por SUNAT.

### PT-14.2 🟨 Comunicación de baja

- **Base:** anular un comprobante aceptado por baja (cuando corresponda) en lugar de NC, con su ticket y consulta de estado.
- **Depende de:** PT-14.1
- **Hecho cuando:** una baja queda aceptada en el ambiente de pruebas.

### PT-14.3 🟨 XML y CDR guardados

- **Base:** guardar XML, CDR y PDF del proveedor en un bucket privado de Storage, con descarga desde la venta.
- **Depende de:** PT-14.1
- **Hecho cuando:** el CDR de una factura se descarga desde el sistema.

### PT-14.4 🟨 Reenvío y pendientes

- **Base:** reintento automático de comprobantes pendientes y alerta de rechazados en el dashboard.
- **Depende de:** PT-14.1
- **Hecho cuando:** un pendiente se reenvía sin intervención.

### PT-14.5 🟨 Emisión manual en SUNAT, General y Declaración

- **Base:** migración `20261219100000_emision_manual_sunat`: modo de emisión (`manual` o `proveedor`), comprobantes por emitir (`emisiones_manuales_erp`), registro de la serie, el número y la fecha que dio SUNAT, corrección auditada, nota de crédito total y `declaracion_mensual_erp`.
- **Interfaz:** Configuración → Facturación electrónica elige el modo; la venta guía los pasos (preparar, emitir con Clave SOL, registrar, subir PDF y XML); Finanzas → General y declaración compara todas las ventas del mes con lo emitido. Las vistas «Demo» y «RUC» se llaman ahora «General» y «Declaración».
- **Límites:** el ERP no verifica ante SUNAT lo registrado a mano. La devolución parcial y la baja de un comprobante manual se resuelven en SUNAT con el contador. La tasa de renta la carga administración; el IGV de compras es estimado.
- **Depende de:** —
- **Hecho cuando:** la migración está en producción y una boleta real emitida en el portal queda registrada con su PDF. Test: `scripts/emision-manual.test.ts`.

### PT-14.6 🟨 Pasar a facturar, numeración y búsquedas

- **Base:** pedido del negocio (2026-12-19): una venta interna se queda en General y entra en Declaración solo al pasarla a facturar; numeración automática; mejores búsquedas y alta de clientes.
- **Interfaz:** «Pasar a facturar» en la venta; en modo manual se elige la serie (E001/EB01 del portal, la serie propia F/B u otra) y se propone el número que sigue; con proveedor, la serie y el número se asignan solos. «No se emitió: volver a General» deshace un registro hecho por error. Filtros de ventas por texto, cobro y comprobante; cotizaciones por número, cliente, documento, placa o trabajo; clientes por nombre, documento, celular o placa, y «Nuevo cliente» sin vehículo. Guía para contratar al proveedor en Configuración → Facturación electrónica.
- **Depende de:** PT-14.5
- **Hecho cuando:** una venta sin facturar no aparece en Declaración, deshacer un registro la saca y libera el número, y las exportaciones usan los mismos filtros que la pantalla.
- **Hecho:** migración `20261220110000_facturar_y_buscar` (`deshacer_registro_manual_erp`, con copia del registro en la auditoría; `numeracion_manual_erp`, `crear_cliente_erp`, vista `clientes_busqueda_erp`, columnas `situacion` y `busqueda` en los listados). La nota de venta se escribe `NV01-000001` en todo el sistema, igual que en su PDF; las cotizaciones siguen con `COT-000001`. Controles nuevos: dígito verificador del RUC, DNI en boletas de más de S/ 700 también por proveedor, y las facturas con servicio de más de S/ 700 no se envían por el proveedor porque pueden llevar detracción y el adaptador todavía no la informa. Test `scripts/facturar-buscar.test.ts`.
- **Falta para ✅:** homologar con el proveedor elegido (PT-14.1), incluida la detracción.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-14-sunat-en-produccion-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).

### Archivo fiscal candidato (2026-12-10)

Bucket privado `archivo-fiscal`, lectura admin/caja, escritura solo servicio, no sobrescritura. Administración recupera individualmente PDF/XML/CDR del enlace de un CPE o NC aceptados del proveedor PSE, con origen HTTPS exacto configurado en `CPE_ARCHIVOS_ORIGENES`, sin token ni redirecciones, límite 8 MiB, descarga privada desde venta. Comprobación básica de formato, no verifica firma digital ni contenido del ZIP. Pendiente CI, homologar orígenes/formatos con proveedor, probar Storage real y descargar un CDR real. No se archiva en modo simulado ni se emite nada.

### Recuperación candidata (2026-12-10)

Endpoint `/api/cron/consulta-fiscal` con secreto de al menos 32 caracteres y `CPE_CONSULTA_AUTOMATICA=1` (apagado por defecto). Solo consulta PSE conocido del ambiente configurado, hasta 3 documentos de antigüedad superior a 5 minutos; no emite ni reserva. Fallos HTTP no se interpretan como rechazo definitivo. Documentos sin proveedor conocido se revisan manualmente. No hay programación cron activa; faltan homologación, prueba de ejecución real, identificación inequívoca de cuenta del proveedor y alerta de rechazados en dashboard. No se cierra el PT.

### Alertas administrativas (2026-12-10)

Dashboard de administración y Conexión SUNAT incluyen incidencias de CPE y notas rechazadas, inciertas, enviando o pendientes, distinguiendo pruebas y producción. Conteos exactos y límite explícito de filas; si una consulta falla no se muestra cero. Usa RLS existente, sin migraciones ni emisiones. Pendiente CI; el cron y homologación siguen pendientes.

Corrección de integración: la superficie admin admite exclusivamente `/api/cron/consulta-fiscal` y, desde el 2026-12-19, `/api/cron/limpieza` (antes recibía 404) como excepción al bloqueo de API externas; la landing la rechaza. El endpoint sigue exigiendo `CRON_SECRET` y habilitación explícita. Prueba de regresión de rutas.

## PT-14.2 — Comunicación de baja en modo simulado (2026-12-18)

- **Base:** migración `20261218110000_comunicacion_baja` (aplicada en producción el 2026-12-19). Tabla `bajas_cpe_erp`; `preparar_baja_cpe` (admin, comprobante aceptado, 7 días calendario desde la emisión, sin nota de crédito, venta sin anular, una baja vigente por comprobante), `iniciar_envio_baja_cpe`, `registrar_respuesta_baja_cpe` (solo clave de servicio) y `bajas_cpe_por_consultar`. Al aceptarse, el comprobante pasa a `anulado`: deja de contar como ingreso en los reportes, que solo cuentan los aceptados, y la venta ya se puede anular. Mientras hay baja no se emite nota de crédito ni se registran cobros.
- **Adaptador:** `payloadBaja` (`generar_anulacion`), `payloadConsultaBaja` (`consultar_anulacion`), `interpretarRespuestaBaja` con ticket y `respuestaSimuladaBaja` en `src/lib/sistema/cpe/pse.ts`.
- **Pantalla:** en la venta, «Comunicar baja» junto a la nota de crédito (con los días que quedan), «Enviar baja a SUNAT» y «Consultar estado de la baja».
- **Pruebas:** `scripts/comunicacion-baja.test.ts` (plazo, exclusión con nota, idempotencia, cobros, permisos, respuesta solo por servicio, anulación y reintento tras rechazo; payload y respuestas del proveedor).
- **Falta para ✅:** homologar los campos `generar_anulacion`/`consultar_anulacion` con el proveedor elegido (PT-14.1) y una baja aceptada en su ambiente de pruebas.

## PT-14.4 — Consulta automática de bajas (2026-12-18)

`/api/cron/consulta-fiscal` también consulta hasta 3 bajas pendientes por ejecución (`bajas_pendientes_servicio`, migración `20261218120000`, aplicada en producción el 2026-12-19) con `consultar_anulacion`; nunca llama a `generar_anulacion`. Sin respuesta confirmada queda «incierto». Pruebas en `scripts/pendientes-fiscales.test.ts`. `vercel.json` programa `/api/cron/consulta-fiscal` una vez al día (13:00 UTC, 8:00 en Lima) y `/api/cron/limpieza` (8:30 UTC); el plan Hobby solo admite ejecuciones diarias y `scripts/vercel-crons.test.ts` lo vigila. Mientras no se configuren `CRON_SECRET` (al menos 32 caracteres) y `CPE_CONSULTA_AUTOMATICA=1` en Vercel, las rutas responden 401 o «deshabilitado» y no hacen nada.
