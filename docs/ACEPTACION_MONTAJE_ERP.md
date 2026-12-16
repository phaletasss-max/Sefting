# Matriz de salida a producción — Sefting ERP

> **2026-12-14:** todo quedó en `main`, publicado en sefting.vercel.app, y la base tiene aplicadas las 161 migraciones (incluida la reconciliación de la línea abandonada). El estado vigente y los requisitos están en [ESTADO.md](ESTADO.md); esta matriz se conserva como criterio de aceptación.

Fecha de corte: 2026-12-14. HEAD de `feat/erp-montaje-integrado`: `f4ebcda84f96189adcebbc4ed2bc00f7fb495066` (commit documental; CI [49326694265](https://github.com/phaletasss-max/Sefting/actions/runs/49326694265) pendiente al corte). Última referencia de código con CI completo: `afbf1fb149112880c2f99a718f945b2055edcadf`, CI [48893802875](https://github.com/phaletasss-max/Sefting/actions/runs/48893802875) (281/281, tipos, lint, build) y restauración [48893803008](https://github.com/phaletasss-max/Sefting/actions/runs/48893803008). Incluye reembolso electrónico de mostrador y archivo reconstruido por firma. Ninguna referencia implica despliegue activo.

## A. Controles obligatorios antes de montar

| Control | Evidencia exigida | Estado |
|---|---|---|
| SHA integrado y exacto para preview | CI cuatro controles verdes + restauración verde para ese SHA | Referencia técnica verificada; volver a verificar HEAD |
| Inventario SQL | Diagnóstico, historial, reconciliación de línea abandonada, paquetes en secuencia; no mezclar SQL Editor con CLI para las mismas versiones | Pendiente en proyecto de pruebas |
| Respaldo | Restaurar copia autorizada en proyecto aislado, verificar tablas, Auth, objetos Storage y acceso | Ensayo sintético aprobado; respaldo real pendiente |
| Separación de ambientes | Preview conectado solo a proyecto de pruebas y dominio de pruebas; secretos exclusivos del entorno | Pendiente |
| Roles | Admin, vendedor, mecánico, caja y almacén con cuentas separadas; negar lecturas fuera de rol y escrituras directas | Pruebas SQL existentes; aceptación autenticada pendiente |
| Operación | Guía de usuario y prueba completa de una persona nueva con capturas privadas | Pendiente |
| Monitoreo | Error controlado en preview, alerta recibida sin datos personales | Pendiente |
| Aprobación | Acta de aceptación del responsable y contador cuando corresponda | Pendiente |

## B. Pruebas de extremo a extremo

| Caso | Resultado exigido | Evidencia técnica disponible |
|---|---|---|
| Taller estándar | Ingreso, OT, cotización, reserva, consumo, calidad, cobro, entrega, PDFs | scripts/ruta-taller.test.ts |
| Diferimiento | S/177 cotizados, S/118 cobrados, acta sin trabajo diferido | scripts/revision-ejecucion-ot.test.ts |
| Entrega | Rechazo con saldo sin autorización, copia de líneas sin precios, acta histórica no reconstruida | scripts/actas-revision.test.ts |
| Devolución de taller | Retorno al origen exacto, saldo y reembolso, costo una sola vez, acta y consumo históricos conservados | scripts/conversion-adicionales-repuestos.test.ts |
| Devolución mostrador | Retornos sucesivos, cierre a cero, stock, CxC y reportes | scripts/devoluciones-parciales-sucesivas.test.ts |
| Reembolso electrónico | Cuenta de origen, referencia externa, egreso vinculado, sin retiro de caja, no anulación genérica | scripts/reembolso-parcial-banco.test.ts; CI del SHA integrado |
| Compras | Recepción parcial, stock, crédito de proveedor, conciliación con CxP | scripts/devolucion-recepcion-parcial.test.ts |
| Bancos | Depósito, cobros, conciliación, caja sin acceso a saldos | scripts/caja-bancos-erp.test.ts |
| Correo | PDF a destinatario ficticio autorizado, sin duplicar; proveedor aceptó ≠ entregado | scripts/correo-cotizacion.test.ts; recepción real pendiente |
| Facturación | PSE homologado, factura/boleta/NC, XML/CDR, consulta de inciertos, baja, correlativos y régimen | Simulaciones; homologación real pendiente |

Todas las pruebas manuales deben registrar SHA, fecha, ambiente, rol, esperado, observado, resultado y evidencia privada. Usar datos ficticios; no subir capturas de clientes ni credenciales.

## C. Interruptores y decisiones

Mantener deshabilitados hasta aceptación de cada recorrido. No cambiar configuración de producción desde una rama de pruebas.

- `privado.control_adicionales_ot.habilitado`: false. Falta compatibilidad fiscal, reversión, cantidades parcialmente ejecutadas, cierre sin importe y aprobación autenticada.
- `privado.control_devoluciones_parciales_erp.habilitado`, `taller_habilitado` y (cuando se integre el candidato bancario) `banco_habilitado`: false. Validar criterio contable de retorno y costos; faltan pagos mixtos, adelantos, FX y NC parcial.
- `SEFTING_ENLACES_CLIENTE=0`: requiere dominio público separado, HTTPS, revisión de enlaces y revocación.
- `SEFTING_CORREO_HABILITADO=0`: proveedor, remitente y destinatario autorizados. No registrar token ni PDF de clientes en Git.
- `SEFTING_DEVOLUCION_RECEPCION_PARCIAL`: no habilitar; la ruta RPC requiere revisión adicional de la barrera en BD. Criterio de valorización y compensación contable pendiente.
- CPE y consultas programadas: ambiente de pruebas, emisión real apagada; verificar proveedor, referencias, régimen y credenciales del responsable antes de cualquier habilitación.
- PT-19 crédito avanzado y PT-26.4 WhatsApp API: decisión de negocio pendiente; no inventar límites, mora, castigos ni proveedor.

## D. Bloqueos de cierre

- Acta completamente inmutable (2026-12-16: el PDF exacto presentado antes de firmar se guarda con SHA-256 y la firma queda unida a él; ver PT-20): se conserva contexto por firma y una copia PDF reconstruida posterior, con SHA-256 y manifiesto. No es el PDF exacto presentado antes de firmar; las imágenes se verifican al reconstruir, no en el instante de la firma. Falta captura atómica de bytes originales, aceptación explícita de contenido y prueba de retención/almacenamiento real. La recepción preliminar antes de autorización está hecha (2026-12-16).
- Homologación fiscal: PT-14.1–4, NC parcial PT-09.3, comunicación de baja, XML/CDR reales y consulta de inciertos.
- Cuentas y crédito: completar casos financieros permitidos y acordar con contador las exclusiones y ajustes.
- PT-18: rama productiva, protección, respaldo real, alertas y capacitación.
- Validación formal por cada PT según [índice](pt/README.md); no cerrar automáticamente por porcentaje o número de commits.

## E. Promoción y contingencia

Responsable: elegir SHA aprobado, confirmar respaldo y restauración, ejecutar diagnóstico antes y después de SQL en pruebas, repetir escenarios positivos y negativos, aceptar, luego planificar ventana autorizada para producción. Promover únicamente código compatible con el esquema ya verificado. Si un control falla, detener; conservar logs, no reintentar envíos fiscales o reembolsos externos inciertos, no borrar movimientos ni manipular historial. Revertir aplicación solo a una versión compatible con el esquema; una restauración de BD requiere evaluación de datos posteriores y autorización explícita. No desplegar ni aplicar SQL con este documento.

## F. Métricas

Referencia documentada al corte: cierre formal 72/111 (64,86 %); indicador técnico ampliado 102/111 (91,89 %, se muestra redondeado como 92 % e incluye parciales). La integración de mejoras dentro de partes existentes no aumenta el número de partes contabilizadas. HEAD documental actual `f4ebcda`; último SHA de código con CI/restauración completos `afbf1fb`. Meta ampliada 106/111 (95,50 %). Nuevos casos de PT-09.2 no son nuevas partes; una mejora no equivale a aceptación formal. El recuento se revisa contra criterios por PT, sin cerrar partes bloqueadas por el negocio.
