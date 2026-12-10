# PT-07 · Costo de ventas y utilidad

| | |
|---|---|
| Estado | 🟨 en curso |
| Prioridad | Fase 2 · Inventario, kardex y costo |
| Zona | Zona 1 · Almacén |
| Partes | 4 |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

Módulos: inventario, kardex, compras y proveedores. Estándar: [ESTANDAR_ERP.md § 3 y § 4](../ESTANDAR_ERP.md#3-estándar-de-inventario).

Código actual de la zona:

- Base: `supabase/migrations/20261203000500_stock_operativo.sql` (`movimientos_stock_erp`, `stock_operativo_saldos`, `privado.mover_stock_erp`, `kardex_stock_erp`, `ajustar_stock_erp`), `20261203000600_compras_erp.sql`, `20261201005120_catalogo_empresa.sql` (`productos`, `existencias`), `20261203001500_maestros_productos.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/inventario/` (stock y `kardex/`), `compras/`, `cxp/`, `productos/`.
- Tests: `scripts/stock-operativo.test.ts`, `scripts/compras-erp.test.ts`, `scripts/maestros-productos.test.ts`.

Hoy el stock es el saldo importado (`existencias.fisico`) más `stock_operativo_saldos.ajuste_neto`, y los movimientos no guardan costo.

## Partes

### PT-07.1 ✅ Costo por venta

> Hecho: las líneas guardan su costo en `costos_venta_erp` (PT-01.3) y la migración `20261207010900_costo_por_venta` agrega la vista `costo_ventas_erp` (venta neta, costo total, utilidad bruta y si todas sus líneas tienen costo, por venta; solo admin). Probado en `utilidad-bruta` y `kardex-costos`.

- **Base:** cada línea de venta guarda `costo_unitario` y `costo_total` (de PT-01.3); la venta suma su costo.
- **Depende de:** PT-01.3
- **Hecho cuando:** cada venta nueva tiene costo.

### PT-07.2 ✅ Utilidad bruta en dashboard y resultados

> Hecho: migración `20261207011000_utilidad_bruta` con `utilidad_bruta_erp(vista, año)` (ventas netas, costo de ventas, utilidad y margen por mes; servicios con costo 0; solo admin). Para no reescribir `dashboard_erp` ni `resumen-erp.tsx` (compartidos) es una función y un componente aparte, `utilidad-bruta.tsx`, con KPI y barras en el dashboard; hoja «Utilidad bruta» en la exportación a Excel. Test `utilidad-bruta`.

- **Base:** `dashboard_erp` y `resultados_mensuales` agregan costo de ventas y utilidad bruta (ventas − costo) por mes; los servicios sin repuestos tienen costo 0 hasta PT-22.
- **Interfaz:** KPI y barra de utilidad en `resumen-erp.tsx`; columna en la exportación a Excel.
- **Test:** `dashboard-anio`: utilidad bruta del mes de prueba.
- **Depende de:** PT-07.1
- **Hecho cuando:** el dashboard muestra la utilidad bruta del mes.

### PT-07.3 🟨 Formatos 12.1 y 13.1 en Excel

> Pendiente de decisión: falta que el contador confirme qué formato debe llevar la empresa y apruebe un mes exportado. El kardex valorizado de PT-01.4 ya tiene los datos (tipo de operación de la Tabla 12 y documento de la Tabla 10).

- **Interfaz:** en Reportes, exportar el Registro de Inventario Permanente en Unidades Físicas (12.1) y Valorizado (13.1) por periodo, con las columnas del formato SUNAT. Confirmar con el contador cuál está obligada a llevar la empresa.
- **Depende de:** PT-01.4
- **Hecho cuando:** el contador revisa un mes exportado y lo aprueba.

### PT-07.4 ✅ Inventario valorizado

> Hecho: migración `20261207011100_inventario_valorizado` con `inventario_valorizado_erp(fecha)` (último saldo del kardex por producto y almacén al cierre del día; solo admin; sin fechas futuras); `diagnostico_inventario_erp` compara su total con la suma de saldos del kardex (`inventario_cuadra`). Reporte `inventario/valorizado/` con exportación a Excel. Test `inventario-valorizado`.

- **Base:** `inventario_valorizado_erp(p_fecha date)`: cantidad, promedio y valor por producto y almacén a una fecha.
- **Interfaz:** reporte y Excel; el diagnóstico compara su total con la suma del kardex.
- **Depende de:** PT-01.4
- **Hecho cuando:** el total coincide con el kardex a la misma fecha.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-07-costo-de-ventas-y-utilidad-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).

### Avance 2026-12-10

Exportación mensual candidata en Reportes → Inventario mensual: hojas 12.1 y 13.1 de revisión con estructura de referencia SUNAT y control de origen, saldos y ajustes del kardex. Admin únicamente, mes cerrado Lima, límite explícito de 20000 filas sin truncamiento silencioso. No inventa CUO, fecha de documento ni clasificaciones fiscales ausentes; no genera PLE. Pendiente CI, validación por contador y completar metadatos contables. Referencia: https://www.sunat.gob.pe/legislacion/superin/2020/anexos-108-2020.pdf .
