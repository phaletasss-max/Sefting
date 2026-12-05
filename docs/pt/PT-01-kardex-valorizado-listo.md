# PT-01 · Kardex valorizado

| | |
|---|---|
| Estado | ✅ listo |
| Prioridad | Fase 2 · Inventario, kardex y costo |
| Zona | Zona 1 · Almacén |
| Partes | 5 |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

Módulos: inventario, kardex, compras y proveedores. Estándar: [ESTANDAR_ERP.md § 3 y § 4](../ESTANDAR_ERP.md#3-estándar-de-inventario).

Código actual de la zona:

- Base: `supabase/migrations/20261203000500_stock_operativo.sql` (`movimientos_stock_erp`, `stock_operativo_saldos`, `privado.mover_stock_erp`, `kardex_stock_erp`, `ajustar_stock_erp`), `20261203000600_compras_erp.sql`, `20261201005120_catalogo_empresa.sql` (`productos`, `existencias`), `20261203001500_maestros_productos.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/inventario/` (stock y `kardex/`), `compras/`, `cxp/`, `productos/`.
- Tests: `scripts/stock-operativo.test.ts`, `scripts/compras-erp.test.ts`, `scripts/maestros-productos.test.ts`.

Hoy el stock es el saldo importado (`existencias.fisico`) más `stock_operativo_saldos.ajuste_neto`, y los movimientos no guardan costo.

## Partes

Base de todo el inventario. Método: **promedio ponderado móvil**.

### PT-01.1 ✅ Movimientos con costo y saldo

> Hecho: migración `20261207010000_kardex_valorizado` (columnas de costo y saldo, `saldos_stock_erp`, `privado.registrar_movimiento_stock_erp` y `privado.valorizar_stock_erp`; `mover_stock_erp` conserva su firma y deriva el costo de la línea de compra o de la venta de origen). Test `scripts/kardex-valorizado.test.ts`.

- **Base:** agregar a `movimientos_stock_erp` las columnas `tipo_sunat` (texto de 2 dígitos, Tabla 12), `costo_unitario`, `costo_total`, `saldo_cantidad`, `costo_promedio` y `saldo_valor`. Crear `public.saldos_stock_erp (producto_id, almacen, cantidad, costo_promedio, valor, actualizado)` con clave primaria `(producto_id, almacen)`. Cambiar `privado.mover_stock_erp` para que reciba el costo de las entradas, calcule el promedio, tome el promedio vigente en las salidas y actualice el saldo en la misma transacción, bloqueando la fila del saldo (`for update`).
- **Reglas:** una entrada recalcula `costo_promedio = (valor + cantidad·costo) / (saldo + cantidad)`; una salida usa el promedio vigente y no lo cambia; con saldo cero el promedio queda en el último valor.
- **Test:** `scripts/kardex-valorizado.test.ts`: compra 10 u a S/ 10 y 10 u a S/ 20 → promedio 15; venta de 5 u sale a 15 y deja 15 u por S/ 225.
- **Depende de:** —
- **Hecho cuando:** el test pasa, y `stock-operativo` y `compras-erp` siguen pasando.

### PT-01.2 ✅ Saldo inicial desde lo importado

> Hecho: migración `20261207010100_saldo_inicial_stock` (movimiento 16 por cada existencia al costo del maestro, recálculo ordenado de los movimientos previos, consultas de stock y catálogo público desde `saldos_stock_erp`, importaciones nuevas como saldo inicial y `diagnostico_inventario_erp` con `stock_cuadra`, `valor_cuadra` y productos sin costo, visible en Estado del ERP). Test `scripts/saldo-inicial-stock.test.ts`. El diagnóstico va en una función propia para no pisar `diagnostico_erp`.

- **Base:** migración que, por cada `existencias` (más `ajuste_neto` vigente), inserta un movimiento `16 · saldo inicial` con el costo de `productos.costo` (0 si no tiene, y se lista en el diagnóstico). Desde aquí, las consultas de stock (`buscar_stock_erp`, `consultar_existencias_sistema`, `almacenes_stock_erp`) leen `saldos_stock_erp`. `existencias` y `stock_operativo_saldos` quedan solo de consulta histórica.
- **Diagnóstico:** `diagnostico_erp` agrega `stock_cuadra`: la suma de movimientos por producto y almacén es igual a `saldos_stock_erp.cantidad`.
- **Test:** cargar existencias de ejemplo, aplicar la migración y comprobar que el stock mostrado no cambia.
- **Depende de:** PT-01.1
- **Hecho cuando:** el stock en pantalla es el mismo antes y después de la migración, y el diagnóstico marca `stock_cuadra`.

### PT-01.3 ✅ Compras, ventas y devoluciones con costo

> Hecho: migración `20261207010200_costo_lineas_venta`. Compras (02) y devoluciones o anulaciones (05) toman su costo en `mover_stock_erp` sin cambiar las funciones de compra, venta ni devolución; cada línea de venta guarda el costo de su salida (01) en `costos_venta_erp` (tabla 1:1 con la línea, solo admin, para no mostrar costos a vendedor y caja), llenada por triggers, así también la cubre cualquier venta nueva (p. ej. desde cotización). El kardex exige costo (`not null`) y el diagnóstico cuenta `lineas_venta_sin_costo`. Tests `kardex-costos`, `ventas-mostrador` y `ventas-taller`.

- **Base:** la recepción de compra entra con `lineas_compra_erp.costo_unitario` (código 02). La venta de mostrador y la de taller salen al promedio vigente (01) y guardan su costo en la línea de venta (`costo_unitario`, para PT-07). Las devoluciones de cliente reingresan al costo con que salieron (05). Las anulaciones revierten con el mismo costo del movimiento original.
- **Test:** ampliar `compras-erp`, `ventas-mostrador` y `ventas-taller`: después de cada flujo, el saldo valorizado es el esperado.
- **Depende de:** PT-01.2
- **Hecho cuando:** ningún movimiento nuevo queda sin costo (`costo_unitario is null` cuenta 0 en el diagnóstico).

### PT-01.4 ✅ Kardex en pantalla

> Hecho: migración `20261207010300_kardex_valorizado_consulta` (`kardex_valorizado_erp` solo admin, con documento de origen y tipo de comprobante de la Tabla 10) y pantalla `inventario/kardex/valorizado/` con buscador, almacén, periodo y «Exportar a Excel». Test `scripts/kardex-consulta.test.ts`.

- **Base:** `public.kardex_valorizado_erp(p_producto text, p_almacen text, p_desde date, p_hasta date)` devuelve el saldo inicial del periodo, los movimientos con documento de origen y el saldo final, en cantidad y soles.
- **Interfaz:** `inventario/kardex/`: elegir producto (buscador), almacén y periodo; tabla con fecha, tipo (código y nombre), documento, entrada, salida, costo unitario, saldo, costo promedio y saldo valorizado; botón «Exportar a Excel» (usar `src/lib/sistema/xlsx.ts`).
- **Test:** la función devuelve el saldo inicial correcto para un periodo que empieza a mitad de los movimientos.
- **Depende de:** PT-01.3
- **Hecho cuando:** el kardex de un producto con compras y ventas cuadra a mano con su saldo.

### PT-01.5 ✅ Movimientos con fecha anterior

> Hecho: migración `20261207010400_kardex_fecha_anterior` (`privado.fechar_movimientos_erp` ubica los movimientos en su fecha, recalcula saldos, promedios y costos de venta posteriores y deja cada cambio en `auditoria` como FECHA/RECALCULO con el motivo; `recibir_compra_con_fecha_erp`, solo admin). La recepción de compras pide fecha y motivo opcionales. Test `scripts/kardex-fecha-anterior.test.ts`.

- **Base:** al registrar un movimiento con fecha anterior al último del mismo producto y almacén, recalcular en orden los saldos y promedios posteriores. El recálculo queda en `auditoria`. Solo admin.
- **Test:** insertar una compra con fecha anterior y comprobar que los costos de las ventas posteriores cambian.
- **Depende de:** PT-01.4
- **Hecho cuando:** el kardex queda ordenado y cuadrado después del recálculo.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-01-kardex-valorizado-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).
