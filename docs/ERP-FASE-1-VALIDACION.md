# Fase 1 · validación y salida controlada

Rama: feat/erp-fase-1-catalogo-cotizaciones. Base: feat/sistema-fase-2.
No fusionar, aplicar migraciones remotas ni promover a producción sin aprobación y resultados reproducibles.

## Migraciones y reversión

- 20261202050000: catálogo, costos privados y configuración.
- 20261202050001: apertura única y ajustes del stock. Sustituye el RPC anterior; elimina costo de productos después de trasladarlo.
- 20261202050002: cotizaciones, revisiones, correlativos, órdenes técnicas y anulación por evento separado.
- 20261202050003: actas, checklist, cierre y Storage privado.
- Los archivos de `supabase/rollback/` se ejecutan en orden inverso únicamente en un entorno ensayado, con respaldo verificado y antes de operar. Sus guardas rechazan revertir registros nuevos. Ante operaciones reales, usar una corrección hacia adelante o restaurar respaldo conciliado. No ejecutar rollback como tarea automática. La reversión ensayada retira el bucket vacío mediante Storage API, nunca mediante DELETE directo.
- Antes de aplicar en un proyecto de pruebas aislado, contar productos, existencias, clientes, vehículos, visitas, actas, cotizaciones y órdenes; comparar cantidades, saldos de apertura, suma de importes y costos. Las migraciones rechazan precisiones que perderían información.
- La primera apertura conserva los saldos históricos, incluidos negativos o inconsistencias de servicios, para conciliación; esos servicios tienen controla_stock=false y no admiten nuevos movimientos.
- Si ya existe un saldo importado al aplicar la migración, se convierte en apertura y se sella. Importaciones posteriores no modifican productos ya existentes ni stock; el RPC y el importador guardan el reporte de diferencias. Los nuevos saldos operativos requieren que la apertura esté cerrada.
- La configuración `precio_incluye_igv` permite ambas modalidades; por defecto false (sin IGV). Confirmar esta semántica del export del ERP anterior con administración antes de cotizar con datos reales.
- Configuración inicial conservadora: descuento global 0%, límite efectivo menor entre perfil y global; vigencia 15 días, IGV 18%, stock negativo bloqueado. Serie configurable antes de emisión. CRUD de categorías exclusivo de administración; las categorías utilizadas no se eliminan.
- La bandera publicar_web no activa rutas públicas ni cambia la landing.
- La aceptación de cotización es registrada internamente por usuario autorizado. No es una firma electrónica certificada.
- Las actas usan evidencia gráfica privada (JPEG/PNG/WebP hasta 3 MB, 30 evidencias por acta; enlaces de 300 segundos). El cierre exige checklist, conformidad, foto y firma. `exigir_acta_ingreso_cerrada` (true por defecto) exige cerrar el acta para iniciar el trabajo, no para asignar la orden. El mecánico solo lee las evidencias de sus órdenes. Los archivos se conservan, no se borran automáticamente.
- No se implementa la venta fiscal/financiera ni consumo automático de inventario en esta fase. La orden conserva cotizacion_id único para su futura integración. El administrador puede cancelar una orden sin movimientos vinculados, con motivo y auditoría; si tiene kardex se bloquea sin reversión automática.

## Ensayos

1. Ejecutar `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.
2. `npm test` utiliza PGlite con datos sintéticos y roles simulados. Valida el flujo anterior adaptado, conteos antes/después, rollback, stock, auditoría, inmutabilidad y permisos SQL. No sustituye una prueba de PostgREST o concurrencia real.
3. Levantar Supabase CLI 3.5.0 **local y desechable** con TOTP habilitado. Aplicar migraciones solo allí. Configurar ERP_TEST_SUPABASE_URL, ERP_TEST_SUPABASE_ANON_KEY, ERP_TEST_SUPABASE_SERVICE_KEY, ERP_TEST_CONFIRM=DISPOSABLE_LOCAL. Ejecutar `npm run test:erp-api`. El script rechaza hosts no locales, crea usuarios ficticios y prueba MFA, API directa, solicitudes simultáneas, Storage y URL firmada. No usarlo sobre datos reales.
4. Antes de producción: confirmar proveedor fiscal futuro, políticas de sedes, semántica de precios, descuento por vendedor, plantillas de documentos, cierre obligatorio de actas, apertura conciliada y estrategias de cancelación de órdenes.
5. Capturas de UI, revisión de accesibilidad, pruebas manuales móvil/escritorio y aprobación de la administradora siguen siendo condiciones de salida; Storage real ya fue ensayado.

## Estado

Validación técnica automatizada aprobada en el commit de código indicado en la matriz de evidencia más reciente. Cierre integral condicionado a revisión visual y confirmación de la administradora. No fusionar ni desplegar.

## Evidencia de estabilización · 2026-12-02

- [CI 46931384474](https://github.com/phaletasss-max/Sefting/actions/runs/46931384474), commit `c9e596a7`: npm ci, lint, typecheck, npm test (9/9) y build aprobados.
- PostgreSQL real: inicialización limpia, migración del esquema histórico con registros sintéticos, comparación de conteos, costos, stock y apertura aprobadas. Reversión de migración 2 conserva costos y stock; retirada del bucket vacío por Storage API aprobada.
- API real: MFA, costos privados y reimportación sin alterar stock aprobaron; la suite se detuvo al intentar editar una cotización aprobada por RPC (P0002, HTTP 500). El documento no se modificó, pero se corrigió la respuesta a rechazo de negocio explícito y se exige nueva ejecución. No se aceptan errores 500 como prueba de denegación.
- Concurrencia de correlativos alcanzó sus aserciones antes del fallo; doble conversión y Storage de evidencias requieren completar la suite. No se declara el cierre ni se aplican migraciones en producción.

## Estabilización final y matriz de evidencia individual · 2026-12-02

**CI https://github.com/phaletasss-max/Sefting/actions/runs/46934716414: SUCCESS** · commit de código `a0e96cf54977398c776f1075f42f0e0154b3e4d2`. Los dos jobs terminaron en success. `npm ci`, `npm run lint`, `npm run typecheck`, `npm test` (9/9, 0 fallos), `npm run build` y `npm run test:erp-api` (regresión existente + 13 casos nominales, 13/13, 0 fallos) aprobaron en la misma ejecución. También aprobaron inicialización limpia, migración de datos sintéticos y reversión, contrato público y limpieza local. No se usa una prueba compartida para acreditar puntos distintos.

| Punto | Nombre de la prueba | Archivo | Resultado | Enlace CI |
|---|---|---|---|---|
| 01 | `01-inactivar-producto-con-historial` | `scripts/erp-acceptance-local.mjs` | PASS · ok 13 | [46934716414](https://github.com/phaletasss-max/Sefting/actions/runs/46934716414/job/143653082036) |
| 01 | `01-catalogo-categorias-codigo-y-servicios` | `scripts/erp-acceptance-local.mjs` | PASS · ok 12 | [46934716414](https://github.com/phaletasss-max/Sefting/actions/runs/46934716414/job/143653082036) |
| 02 | `02-costos-denegados-por-api-real` | `scripts/erp-acceptance-local.mjs` | PASS · ok 1; suite API completa verde | [46934716414](https://github.com/phaletasss-max/Sefting/actions/runs/46934716414/job/143653082036) |
| 03 | `03-mecanicos-evidencias-propias-y-ajenas` | `scripts/erp-acceptance-local.mjs` | PASS · ok 10 | [46934716414](https://github.com/phaletasss-max/Sefting/actions/runs/46934716414/job/143653082036) |
| 04 | `04-bloquea-stock-negativo` | `scripts/erp-acceptance-local.mjs` | PASS · ok 2 | [46934716414](https://github.com/phaletasss-max/Sefting/actions/runs/46934716414/job/143653082036) |
| 05 | `05-reimportacion-sin-stock-duplicado` | `scripts/erp-acceptance-local.mjs` | PASS · ok 3 | [46934716414](https://github.com/phaletasss-max/Sefting/actions/runs/46934716414/job/143653082036) |
| 06 | `06-calculo-igv-18-ambas-modalidades` | `scripts/erp-acceptance-local.mjs` | PASS · ok 4 | [46934716414](https://github.com/phaletasss-max/Sefting/actions/runs/46934716414/job/143653082036) |
| 07 | `07-descuento-sobre-limite-exige-autorizacion` | `scripts/erp-acceptance-local.mjs` | PASS · ok 5 | [46934716414](https://github.com/phaletasss-max/Sefting/actions/runs/46934716414/job/143653082036) |
| 08 | `08-transiciones-y-vencimiento-por-consulta` | `scripts/erp-acceptance-local.mjs` | PASS · ok 6 | [46934716414](https://github.com/phaletasss-max/Sefting/actions/runs/46934716414/job/143653082036) |
| 09 | `09-inmutabilidad-rest-y-sql` | `scripts/erp-acceptance-local.mjs` | PASS · ok 7 | [46934716414](https://github.com/phaletasss-max/Sefting/actions/runs/46934716414/job/143653082036) |
| 10 | `10-correlativos-concurrentes-sin-duplicados` | `scripts/erp-acceptance-local.mjs` | PASS · ok 8; ocho solicitudes | [46934716414](https://github.com/phaletasss-max/Sefting/actions/runs/46934716414/job/143653082036) |
| 11 | `11-doble-conversion-real-sin-materiales-duplicados` | `scripts/erp-acceptance-local.mjs` | PASS · ok 9 | [46934716414](https://github.com/phaletasss-max/Sefting/actions/runs/46934716414/job/143653082036) |
| 12 | `12-storage-limites-vencimiento-y-acta-cerrada` | `scripts/erp-acceptance-local.mjs` | PASS · ok 11 | [46934716414](https://github.com/phaletasss-max/Sefting/actions/runs/46934716414/job/143653082036) |
| 13 | `13-migraciones-reversion-conciliadas` | `scripts/ci/erp-legacy-check.sh; erp-legacy-rollback-final.sql` | PASS · registro nominal CI | [46934716414](https://github.com/phaletasss-max/Sefting/actions/runs/46934716414/job/143653082036) |
| 13 | `13-reversion-bloqueada-con-operaciones` | `.github/workflows/erp-fase-1.yml` | PASS · registro nominal CI | [46934716414](https://github.com/phaletasss-max/Sefting/actions/runs/46934716414/job/143653082036) |
| 14 | `14-contrato-publico-sin-cambios` | `scripts/ci/erp-public-contract.sh` | PASS automatizado; visual pendiente | [46934716414](https://github.com/phaletasss-max/Sefting/actions/runs/46934716414/job/143653082220) |

### Comportamiento de vencimiento elegido

- Por consulta autorizada, no por cron ni tarea de producción. `actualizar_vencimientos_erp(p_visita, p_documento)` materializa el cambio de estado antes de leer listado, detalle, edición, nueva revisión, ficha de visita o PDF. Los roles admin, vendedor y caja pueden ejecutar esa actualización limitada; mecánico y anónimo no. La operación es idempotente y registra actor y motivo en historial.
- `vigente_hasta` incluye el día indicado en America/Lima; al día siguiente borrador o enviada pasan a vencida al consultar. No se permite enviar, aprobar, rechazar, autorizar descuento o renovar el borrador vencido, aunque aún no se haya consultado. Se conserva la acción manual de vencimiento para documentos realmente vencidos.
- Transiciones: borrador → enviada/vencida; enviada → aprobada/rechazada/vencida. Autorizar descuento mantiene borrador. Anulación administrativa de enviada o aprobada válida (sin orden asociada) es un evento separado, no mutación del original. Rechazada, vencida y anulada no vuelven a estados anteriores; cambios se hacen en nueva revisión. Una aprobada no se modifica y conserva sus ítems.

### Regla normativa de cálculo monetario del ERP (fase 1)

Fuente de verdad: RPC `guardar_cotizacion_erp` en `supabase/migrations/20261202050002_erp_cotizaciones_ordenes.sql`. No recalcular importes definitivos con números binarios JavaScript ni en el PDF. La moneda es PEN. Los importes nuevos se calculan en PostgreSQL con `numeric`; cantidad hasta cuatro decimales, precio unitario y porcentaje de descuento hasta dos decimales. La tasa se conserva con dos decimales. Los importes monetarios se redondean **por línea a dos decimales** usando `round(numeric,2)`: al más próximo, empate exacto alejándose de cero (para importes positivos, mitad hacia arriba; no redondeo bancario). Ejemplo: 1.005 → 1.01. Los totales del documento son sumas de valores de línea ya redondeados, sin una segunda liquidación del impuesto sobre el subtotal global.

Para cada línea, sea Q la cantidad, P el precio unitario del catálogo, D el porcentaje de descuento y t la tasa IGV como fracción (18% = 0.18):

1. Bruto B = round(Q × P, 2).
2. Descuento R = round(B × D / 100, 2).
3. Importe descontado N = B − R.
4. Si la línea es afecta y `precio_incluye_igv=false`: base S = N; IGV I = round(S × t, 2); total T = S + I.
5. Si la línea es afecta y `precio_incluye_igv=true`: base S = round(N / (1+t), 2); IGV I = N − S; total T = N. Obtener el IGV por diferencia garantiza que no se altere el precio final descontado.
6. Si no es afecta: S = N, I = 0, T = N, en ambas modalidades.
7. Cabecera: subtotal = suma(S), IGV = suma(I), descuento_total = suma(R), total = subtotal + IGV = suma(T). El descuento se expresa en la modalidad del precio ingresado: con impuesto incluido si corresponde; no interpretarlo automáticamente como descuento de base tributaria.

Cada cotización conserva tasa, modalidad y los snapshots de los ítems (precio, cantidad, descuento, afectación, base, impuesto, total y descripción). Un borrador editado se recalcula según configuración y catálogo vigentes; el documento aprobado y sus ítems son inmutables. Cambios posteriores requieren una revisión. Documentos históricos conservan sus importes y tasa 18%, sin inventar líneas ausentes. La modalidad provisional es sin IGV; administración debe confirmar la semántica del export antes de operar.

**Futura facturación electrónica (fuera de fase 1):** una cotización o PDF interno no es comprobante tributario. Al integrar la emisión se definirá con contabilidad y el proveedor/modalidad autorizados el mapeo de afectaciones, bases, descuentos, precisión de valores unitarios, redondeo por línea/documento, totales y eventuales ajustes permitidos conforme a las especificaciones vigentes de SUNAT y del formato de intercambio. La bandera booleana de afectación actual no sustituye la clasificación tributaria completa. Validar XML, representación impresa y respuesta de aceptación en sandbox; comparar importe por importe con la venta y el snapshot aprobado, incluidas líneas exoneradas/inafectas u otros casos aplicables. Si una regla fiscal exige una diferencia, bloquear emisión y resolverla con contabilidad mediante documento de venta/revisión o ajuste explícito y auditable según corresponda; nunca alterar una cotización aprobada ni ocultar diferencias. No se presupone que el redondeo interno sea suficiente para todos los casos fiscales ni se cambia hoy su fórmula.

### Evidencia de importes

Con cantidades 1.3333 y 0.3333, precio 50.00 por unidad, descuento de 7.50% en la primera línea y tasa 18%: sin IGV incluido, subtotal 78.34, IGV 14.10, total 92.44; con IGV incluido, subtotal 66.39, IGV 11.95, total 78.34. Se verifican los importes por línea y la suma documental, además del snapshot de modalidad y tasa.

### Alcance y salida

- 01–13: criterios automatizados acreditados individualmente. 14: todas las verificaciones automatizadas verdes; queda revisión visual en escritorio, móvil, navegación y PDFs. La prueba 14 compara archivos de la web pública con la base 88e07b679a76fbd85115a9c3dc7ca3590977eafa y comprueba que el único cambio de next.config.ts es el límite de 4 MB para acciones de servidor.
- Storage: la generación de enlaces y las descargas autenticadas se autorizan por orden asignada. Las URLs firmadas son credenciales portadoras: quien recibe una URL válida puede usarla hasta que venza; no compartirlas. La UI solicita 300 segundos y la prueba valida vencimiento real de una URL corta. No se afirma que la URL firmada esté vinculada a una sesión ni que toda solicitud directa de un usuario autorizado tenga TTL máximo de 300 segundos.
- Pendiente con administradora: interpretación de precios del ERP 360 Pro (configuración actual sin IGV, no decisión definitiva), topes de descuento, correlativos, política de acta de ingreso (activa por defecto), conciliación de export real y plantillas. Ensayos realizados con datos sintéticos, no con información de clientes reales. La facturación, compras, caja y kardex operativo completo quedan fuera de esta fase.
- No se modificaron las siete migraciones anteriores a ERP fase 1, no se crearon migraciones nuevas adicionales, no se aplicó ninguna migración remota, no se fusionaron ramas y no se inició ERP fase 2. Este registro documenta el commit de código ensayado; un commit posterior exclusivamente documental no cambia el código validado.

## Cierre administrativo y control de evidencias

- Ejecución final de código comprobada: [46934716414](https://github.com/phaletasss-max/Sefting/actions/runs/46934716414), ambos jobs SUCCESS. La ejecución anterior 46934424333 también pasó. La matriz anterior enlaza el run final, no una estimación.
- Checklist: 01–13 acreditados; **14 permanece sin marcar** hasta confirmación explícita de la validación visual por el responsable. No se declara cierre integral por actualizar documentación.
- [Guion de prueba manual y seed local](ERP-FASE-1-PRUEBA-MANUAL.md) · [Procedimiento condicionado de paso a producción](ERP-FASE-1-PASO-A-PRODUCCION.md).
- El primer commit de este cierre exclusivamente documental (`f1632bd`) disparó [CI 46955460746](https://github.com/phaletasss-max/Sefting/actions/runs/46955460746); aún estaba en curso al preparar la corrección del guion. Las ejecuciones posteriores del commit exclusivamente documental se consultan en [Actions de la rama](https://github.com/phaletasss-max/Sefting/actions?query=branch%3Afeat%2Ferp-fase-1-catalogo-cotizaciones). Un run pendiente no constituye evidencia de aprobación. No se ejecutaron los procedimientos del guion ni de producción al redactar estos documentos.
