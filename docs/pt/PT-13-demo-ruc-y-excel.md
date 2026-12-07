# PT-13 · Demo/RUC y Excel en todo el sistema

| | |
|---|---|
| Estado | ⬜ pendiente |
| Prioridad | Fase 5 · Administración y plataforma |
| Zona | Zona 6 · Administración y plataforma |
| Partes | 3 |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

Módulos: configuración, permisos, reportes y exportaciones, y operación del sistema.

Código actual de la zona:

- Base: `20261202040628_0_sistema_acceso.sql` (`perfiles`, roles, `auditoria`, `sedes`), `empresa` (en `20261201005120_catalogo_empresa.sql`), `20261203001300_diagnostico_erp.sql`, `20261203001600_dashboard_erp.sql`, `20261203002100_dashboard_anio.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/seguridad/`, `diagnostico/`, `dashboard/` (con `exportar/`), `reportes/`.
- Lógica: `src/lib/sistema/auth.ts` (`requireAccess`), `menu.ts`, `xlsx.ts`, `dashboard.ts`, `regimenes.ts`.
- Tests: `scripts/sistema-acceso.test.ts`, `diagnostico-erp.test.ts`, `dashboard-erp.test.ts`, `dashboard-anio.test.ts`.

## Partes

### PT-13.1 ✅ Filtro Demo/RUC en listados

- **Base:** el mismo criterio del dashboard (RUC = comprobante aceptado por SUNAT en producción) en ventas, reportes y CxC.
- **Depende de:** —
- **Hecho cuando:** el listado de ventas filtra Demo y RUC.
- **Hecho:** migración `20261207050300_ventas_demo_ruc` (vista `ventas_demo_ruc_erp` con la columna `fiscal`, mismo criterio del dashboard y visible para admin, vendedor y caja); el listado de ventas filtra Demo/RUC y por rango de fechas. Reutilizable: `src/lib/sistema/demo-ruc.ts` (`filtrosListado`, `aplicarFiltros`, `rutaExportar`) y `src/components/sistema/filtro-listado.tsx` (`FiltroListado`). Pendiente: CxC (`cxc-consulta.ts`, área de cobros PT-28) puede filtrar con la misma vista; «Reporte del taller» solo cuenta visitas y no lleva montos. Test: `scripts/ventas-demo-ruc.test.ts`.

### PT-13.2 ✅ Exportar a Excel en cada listado

- **Interfaz:** botón «Exportar a Excel» con los filtros activos en ventas, compras, CxP, CxC, inventario, kardex, cotizaciones, clientes y caja (usar `src/lib/sistema/xlsx.ts` y una ruta `exportar/route.ts` por módulo, como `dashboard/exportar`).
- **Depende de:** —
- **Hecho cuando:** cada listado exporta lo que muestra.
- **Hecho:** helper `src/lib/sistema/exportar.ts` (`respuestaXlsx`, `fechaLima`, `numero`, límite de 20 000 filas con aviso) y una ruta `exportar/route.ts` con los filtros activos en ventas (Demo/RUC y fechas), compras (fechas), CxP (estado), inventario, kardex, cotizaciones, clientes y caja; CxC ya tenía `cxc/excel`. Migración `20261207050400_exportaciones_erp` (`exportar_existencias_erp`, `exportar_kardex_erp`, admin/vendedor/caja). Test: `scripts/exportaciones-erp.test.ts`.

### PT-13.3 🟨 Reportes del pedido

- **Interfaz:** ventas por servicio, por mecánico y por cliente; rotación de inventario; productos más vendidos; stock crítico; cuentas por cobrar y por pagar; todo con Excel y PDF.
- **Depende de:** PT-07.2, PT-22.3, PT-28.2
- **Hecho cuando:** la gerencia obtiene cada reporte del pedido sin pedir ayuda.
- **Candidato:** ventas vigentes por cliente y descripción exacta de artículo/servicio, filtro mensual Lima Demo/RUC, Excel/PDF desde el mismo RPC, diferencias de cabecera y líneas visibles. No incluye todavía atribución a mecánicos, rotación, stock crítico, CxC y CxP en este centro. Pendiente CI y recorrido autenticado.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-13-demo-ruc-y-excel-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).

### Reportes financieros

Candidato: CxP de compras y manuales en Excel/PDF, totales sin límite y detalle de hasta 1000 cuentas con aviso. CxC añade PDF resumen por cliente con filtros existentes. Centro de gerencia enlaza CxC, CxP y productividad. Faltan ventas por mecánico, rotación, stock crítico y recorrido autenticado.

### Reportes de inventario

Candidato: rotación operativa por producto y periodo (salida neta de ventas/consumo dividida por promedio de apertura y cierre), stock crítico actual con reservas y sin tránsito, Excel/PDF, acceso admin y límites explícitos. No sustituye la rotación contable ni modifica la consulta del dashboard. Pendiente CI, revisión autenticada y ventas por mecánico.

### Ventas por responsable del taller

Candidato: ventas vigentes por responsable actual de la OT, con grupos separados de mostrador y sin responsable. Una venta se contabiliza una sola vez; los importes se concilian. No es reparto de comisiones ni atribución histórica de ejecución. Excel y PDF, filtro Demo/RUC y mes Lima. Pendiente CI y confirmación del criterio comercial en revisión manual.
