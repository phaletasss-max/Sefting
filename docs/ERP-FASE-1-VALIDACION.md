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
5. Capturas de UI, revisión de accesibilidad, pruebas manuales móvil/escritorio, ensayo real de Storage y aprobación del cliente siguen siendo condiciones de salida.

## Estado

Validación técnica automatizada aprobada en el commit de código indicado en la matriz de evidencia más reciente. Cierre integral condicionado a revisión visual y confirmación de la administradora. No fusionar ni desplegar.

## Evidencia de estabilización · 2026-12-02

- [CI 46931384474](https://github.com/phaletasss-max/Sefting/actions/runs/46931384474), commit `c9e596a7`: npm ci, lint, typecheck, npm test (9/9) y build aprobados.
- PostgreSQL real: inicialización limpia, migración del esquema histórico con registros sintéticos, comparación de conteos, costos, stock y apertura aprobadas. Reversión de migración 2 conserva costos y stock; retirada del bucket vacío por Storage API aprobada.
- API real: MFA, costos privados y reimportación sin alterar stock aprobaron; la suite se detuvo al intentar editar una cotización aprobada por RPC (P0002, HTTP 500). El documento no se modificó, pero se corrigió la respuesta a rechazo de negocio explícito y se exige nueva ejecución. No se aceptan errores 500 como prueba de denegación.
- Concurrencia de correlativos alcanzó sus aserciones antes del fallo; doble conversión y Storage de evidencias requieren completar la suite. No se declara el cierre ni se aplican migraciones en producción.

## Estabilización final y matriz de evidencia individual · 2026-12-02

**CI https://github.com/phaletasss-max/Sefting/actions/runs/46934424333: SUCCESS** · commit de código `0f41ae042590978e44f65e98eb115dc80d8ca76d`. Los dos jobs terminaron en success. `npm ci`, `npm run lint`, `npm run typecheck`, `npm test` (9/9, 0 fallos), `npm run build` y `npm run test:erp-api` (regresión existente + 13 casos nominales, 13/13, 0 fallos) aprobaron en la misma ejecución. También aprobaron inicialización limpia, migración de datos sintéticos y reversión, contrato público y limpieza local. No se usa una prueba compartida para acreditar puntos distintos.

| Punto | Nombre de la prueba | Archivo | Resultado | Enlace CI |
|---|---|---|---|---|
| 01 | `01-inactivar-producto-con-historial` | `scripts/erp-acceptance-local.mjs` | PASS · ok 13 | [46934424333](https://github.com/phaletasss-max/Sefting/actions/runs/46934424333/job/143652139875) |
| 01 | `01-catalogo-categorias-codigo-y-servicios` | `scripts/erp-acceptance-local.mjs` | PASS · ok 12 | [46934424333](https://github.com/phaletasss-max/Sefting/actions/runs/46934424333/job/143652139875) |
| 02 | `02-costos-denegados-por-api-real` | `scripts/erp-acceptance-local.mjs` | PASS · ok 1; suite API completa verde | [46934424333](https://github.com/phaletasss-max/Sefting/actions/runs/46934424333/job/143652139875) |
| 03 | `03-mecanicos-evidencias-propias-y-ajenas` | `scripts/erp-acceptance-local.mjs` | PASS · ok 10 | [46934424333](https://github.com/phaletasss-max/Sefting/actions/runs/46934424333/job/143652139875) |
| 04 | `04-bloquea-stock-negativo` | `scripts/erp-acceptance-local.mjs` | PASS · ok 2 | [46934424333](https://github.com/phaletasss-max/Sefting/actions/runs/46934424333/job/143652139875) |
| 05 | `05-reimportacion-sin-stock-duplicado` | `scripts/erp-acceptance-local.mjs` | PASS · ok 3 | [46934424333](https://github.com/phaletasss-max/Sefting/actions/runs/46934424333/job/143652139875) |
| 06 | `06-calculo-igv-18-ambas-modalidades` | `scripts/erp-acceptance-local.mjs` | PASS · ok 4 | [46934424333](https://github.com/phaletasss-max/Sefting/actions/runs/46934424333/job/143652139875) |
| 07 | `07-descuento-sobre-limite-exige-autorizacion` | `scripts/erp-acceptance-local.mjs` | PASS · ok 5 | [46934424333](https://github.com/phaletasss-max/Sefting/actions/runs/46934424333/job/143652139875) |
| 08 | `08-transiciones-y-vencimiento-por-consulta` | `scripts/erp-acceptance-local.mjs` | PASS · ok 6 | [46934424333](https://github.com/phaletasss-max/Sefting/actions/runs/46934424333/job/143652139875) |
| 09 | `09-inmutabilidad-rest-y-sql` | `scripts/erp-acceptance-local.mjs` | PASS · ok 7 | [46934424333](https://github.com/phaletasss-max/Sefting/actions/runs/46934424333/job/143652139875) |
| 10 | `10-correlativos-concurrentes-sin-duplicados` | `scripts/erp-acceptance-local.mjs` | PASS · ok 8; ocho solicitudes | [46934424333](https://github.com/phaletasss-max/Sefting/actions/runs/46934424333/job/143652139875) |
| 11 | `11-doble-conversion-real-sin-materiales-duplicados` | `scripts/erp-acceptance-local.mjs` | PASS · ok 9 | [46934424333](https://github.com/phaletasss-max/Sefting/actions/runs/46934424333/job/143652139875) |
| 12 | `12-storage-limites-vencimiento-y-acta-cerrada` | `scripts/erp-acceptance-local.mjs` | PASS · ok 11 | [46934424333](https://github.com/phaletasss-max/Sefting/actions/runs/46934424333/job/143652139875) |
| 13 | `13-migraciones-reversion-conciliadas` | `scripts/ci/erp-legacy-check.sh; erp-legacy-rollback-final.sql` | PASS · registro nominal CI | [46934424333](https://github.com/phaletasss-max/Sefting/actions/runs/46934424333/job/143652139875) |
| 13 | `13-reversion-bloqueada-con-operaciones` | `.github/workflows/erp-fase-1.yml` | PASS · registro nominal CI | [46934424333](https://github.com/phaletasss-max/Sefting/actions/runs/46934424333/job/143652139875) |
| 14 | `14-contrato-publico-sin-cambios` | `scripts/ci/erp-public-contract.sh` | PASS automatizado; visual pendiente | [46934424333](https://github.com/phaletasss-max/Sefting/actions/runs/46934424333/job/143652140726) |

### Comportamiento de vencimiento elegido

- Por consulta autorizada, no por cron ni tarea de producción. `actualizar_vencimientos_erp(p_visita, p_documento)` materializa el cambio de estado antes de leer listado, detalle, edición, nueva revisión, ficha de visita o PDF. Los roles admin, vendedor y caja pueden ejecutar esa actualización limitada; mecánico y anónimo no. La operación es idempotente y registra actor y motivo en historial.
- `vigente_hasta` incluye el día indicado en America/Lima; al día siguiente borrador o enviada pasan a vencida al consultar. No se permite enviar, aprobar, rechazar, autorizar descuento o renovar el borrador vencido, aunque aún no se haya consultado. Se conserva la acción manual de vencimiento para documentos realmente vencidos.
- Transiciones: borrador → enviada/vencida; enviada → aprobada/rechazada/vencida. Autorizar descuento mantiene borrador. Anulación administrativa de enviada o aprobada válida (sin orden asociada) es un evento separado, no mutación del original. Rechazada, vencida y anulada no vuelven a estados anteriores; cambios se hacen en nueva revisión. Una aprobada no se modifica y conserva sus ítems.

### Evidencia de importes

Con cantidades 1.3333 y 0.3333, precio 50.00 por unidad, descuento de 7.50% en la primera línea y tasa 18%: sin IGV incluido, subtotal 78.34, IGV 14.10, total 92.44; con IGV incluido, subtotal 66.39, IGV 11.95, total 78.34. Se verifican los importes por línea y la suma documental, además del snapshot de modalidad y tasa.

### Alcance y salida

- 01–13: criterios automatizados acreditados individualmente. 14: todas las verificaciones automatizadas verdes; queda revisión visual en escritorio, móvil, navegación y PDFs. La prueba 14 compara archivos de la web pública con la base 88e07b679a76fbd85115a9c3dc7ca3590977eafa y comprueba que el único cambio de next.config.ts es el límite de 4 MB para acciones de servidor.
- Storage: la generación de enlaces y las descargas autenticadas se autorizan por orden asignada. Las URLs firmadas son credenciales portadoras: quien recibe una URL válida puede usarla hasta que venza; no compartirlas. La UI solicita 300 segundos y la prueba valida vencimiento real de una URL corta. No se afirma que la URL firmada esté vinculada a una sesión ni que toda solicitud directa de un usuario autorizado tenga TTL máximo de 300 segundos.
- Pendiente con administradora: interpretación de precios del ERP 360 Pro (configuración actual sin IGV, no decisión definitiva), topes de descuento, correlativos, política de acta de ingreso (activa por defecto), conciliación de export real y plantillas. Ensayos realizados con datos sintéticos, no con información de clientes reales. La facturación, compras, caja y kardex operativo completo quedan fuera de esta fase.
- No se modificaron las siete migraciones anteriores a ERP fase 1, no se crearon migraciones nuevas adicionales, no se aplicó ninguna migración remota, no se fusionaron ramas y no se inició ERP fase 2. Este registro documenta el commit de código ensayado; un commit posterior que solo modifica estos dos Markdown no cambia el código validado.
