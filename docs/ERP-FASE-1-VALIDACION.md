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

Código en rama de trabajo. La existencia de tests no equivale a resultados aprobados. Consultar resultados de CI o ejecutar los comandos en una copia aislada; registrar salidas y fecha en AVANCE.md antes de aprobar el PR.

## Evidencia de estabilización · 2026-12-02

- [CI 46931384474](https://github.com/phaletasss-max/Sefting/actions/runs/46931384474), commit `c9e596a7`: npm ci, lint, typecheck, npm test (9/9) y build aprobados.
- PostgreSQL real: inicialización limpia, migración del esquema histórico con registros sintéticos, comparación de conteos, costos, stock y apertura aprobadas. Reversión de migración 2 conserva costos y stock; retirada del bucket vacío por Storage API aprobada.
- API real: MFA, costos privados y reimportación sin alterar stock aprobaron; la suite se detuvo al intentar editar una cotización aprobada por RPC (P0002, HTTP 500). El documento no se modificó, pero se corrigió la respuesta a rechazo de negocio explícito y se exige nueva ejecución. No se aceptan errores 500 como prueba de denegación.
- Concurrencia de correlativos alcanzó sus aserciones antes del fallo; doble conversión y Storage de evidencias requieren completar la suite. No se declara el cierre ni se aplican migraciones en producción.
