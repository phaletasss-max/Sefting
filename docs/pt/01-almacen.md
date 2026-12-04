# Zona 1 · Almacén

Módulos: inventario, kardex, compras y proveedores. Estándar: [ESTANDAR_ERP.md § 3 y § 4](../ESTANDAR_ERP.md#3-estándar-de-inventario).

Código actual de la zona:

- Base: `supabase/migrations/20261203000500_stock_operativo.sql` (`movimientos_stock_erp`, `stock_operativo_saldos`, `privado.mover_stock_erp`, `kardex_stock_erp`, `ajustar_stock_erp`), `20261203000600_compras_erp.sql`, `20261201005120_catalogo_empresa.sql` (`productos`, `existencias`), `20261203001500_maestros_productos.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/inventario/` (stock y `kardex/`), `compras/`, `cxp/`, `productos/`.
- Tests: `scripts/stock-operativo.test.ts`, `scripts/compras-erp.test.ts`, `scripts/maestros-productos.test.ts`.

Hoy el stock es el saldo importado (`existencias.fisico`) más `stock_operativo_saldos.ajuste_neto`, y los movimientos no guardan costo.

---

## PT-01 · Kardex valorizado

Base de todo el inventario. Método: **promedio ponderado móvil**.

### PT-01.1 ⬜ Movimientos con costo y saldo

- **Base:** agregar a `movimientos_stock_erp` las columnas `tipo_sunat` (texto de 2 dígitos, Tabla 12), `costo_unitario`, `costo_total`, `saldo_cantidad`, `costo_promedio` y `saldo_valor`. Crear `public.saldos_stock_erp (producto_id, almacen, cantidad, costo_promedio, valor, actualizado)` con clave primaria `(producto_id, almacen)`. Cambiar `privado.mover_stock_erp` para que reciba el costo de las entradas, calcule el promedio, tome el promedio vigente en las salidas y actualice el saldo en la misma transacción, bloqueando la fila del saldo (`for update`).
- **Reglas:** una entrada recalcula `costo_promedio = (valor + cantidad·costo) / (saldo + cantidad)`; una salida usa el promedio vigente y no lo cambia; con saldo cero el promedio queda en el último valor.
- **Test:** `scripts/kardex-valorizado.test.ts`: compra 10 u a S/ 10 y 10 u a S/ 20 → promedio 15; venta de 5 u sale a 15 y deja 15 u por S/ 225.
- **Depende de:** —
- **Hecho cuando:** el test pasa, y `stock-operativo` y `compras-erp` siguen pasando.

### PT-01.2 ⬜ Saldo inicial desde lo importado

- **Base:** migración que, por cada `existencias` (más `ajuste_neto` vigente), inserta un movimiento `16 · saldo inicial` con el costo de `productos.costo` (0 si no tiene, y se lista en el diagnóstico). Desde aquí, las consultas de stock (`buscar_stock_erp`, `consultar_existencias_sistema`, `almacenes_stock_erp`) leen `saldos_stock_erp`. `existencias` y `stock_operativo_saldos` quedan solo de consulta histórica.
- **Diagnóstico:** `diagnostico_erp` agrega `stock_cuadra`: la suma de movimientos por producto y almacén es igual a `saldos_stock_erp.cantidad`.
- **Test:** cargar existencias de ejemplo, aplicar la migración y comprobar que el stock mostrado no cambia.
- **Depende de:** PT-01.1
- **Hecho cuando:** el stock en pantalla es el mismo antes y después de la migración, y el diagnóstico marca `stock_cuadra`.

### PT-01.3 ⬜ Compras, ventas y devoluciones con costo

- **Base:** la recepción de compra entra con `lineas_compra_erp.costo_unitario` (código 02). La venta de mostrador y la de taller salen al promedio vigente (01) y guardan su costo en la línea de venta (`costo_unitario`, para PT-07). Las devoluciones de cliente reingresan al costo con que salieron (05). Las anulaciones revierten con el mismo costo del movimiento original.
- **Test:** ampliar `compras-erp`, `ventas-mostrador` y `ventas-taller`: después de cada flujo, el saldo valorizado es el esperado.
- **Depende de:** PT-01.2
- **Hecho cuando:** ningún movimiento nuevo queda sin costo (`costo_unitario is null` cuenta 0 en el diagnóstico).

### PT-01.4 ⬜ Kardex en pantalla

- **Base:** `public.kardex_valorizado_erp(p_producto text, p_almacen text, p_desde date, p_hasta date)` devuelve el saldo inicial del periodo, los movimientos con documento de origen y el saldo final, en cantidad y soles.
- **Interfaz:** `inventario/kardex/`: elegir producto (buscador), almacén y periodo; tabla con fecha, tipo (código y nombre), documento, entrada, salida, costo unitario, saldo, costo promedio y saldo valorizado; botón «Exportar a Excel» (usar `src/lib/sistema/xlsx.ts`).
- **Test:** la función devuelve el saldo inicial correcto para un periodo que empieza a mitad de los movimientos.
- **Depende de:** PT-01.3
- **Hecho cuando:** el kardex de un producto con compras y ventas cuadra a mano con su saldo.

### PT-01.5 ⬜ Movimientos con fecha anterior

- **Base:** al registrar un movimiento con fecha anterior al último del mismo producto y almacén, recalcular en orden los saldos y promedios posteriores. El recálculo queda en `auditoria`. Solo admin.
- **Test:** insertar una compra con fecha anterior y comprobar que los costos de las ventas posteriores cambian.
- **Depende de:** PT-01.4
- **Hecho cuando:** el kardex queda ordenado y cuadrado después del recálculo.

---

## PT-02 · Maestro de inventario

### PT-02.1 ⬜ Datos de inventario del producto

- **Base:** agregar a `productos`: `unidad_sunat` (NIU, GLL, KGM, LTR, MTR, ZZ…), `stock_minimo`, `stock_maximo`, `ubicacion` y `permite_negativo` (por defecto falso). Actualizar `listar_productos_erp` y el guardado del maestro.
- **Interfaz:** campos en el formulario de `productos/formulario.tsx`.
- **Test:** `maestros-productos`: se guardan y validan (mínimo ≤ máximo, unidad del catálogo).
- **Depende de:** —
- **Hecho cuando:** se editan desde la pantalla de productos.

### PT-02.2 ⬜ Almacenes administrables

- **Base:** tabla `public.almacenes (id, nombre, sede_id, responsable_id, activo)` con los almacenes que hoy salen de `almacenes_stock_erp`; funciones para crear, editar y desactivar (solo admin).
- **Interfaz:** sección en Configuración o en Inventario.
- **Depende de:** PT-01.2
- **Hecho cuando:** se crea un almacén nuevo y aparece en compras, ventas y ajustes.

### PT-02.3 ⬜ Sin stock negativo

- **Base:** `mover_stock_erp` rechaza una salida que deja saldo negativo, salvo `permite_negativo`, con el mensaje «Stock insuficiente de {producto} en {almacén}: hay {saldo}».
- **Test:** venta de mostrador de más unidades que el stock → rechazada.
- **Depende de:** PT-01.3, PT-02.1
- **Hecho cuando:** ninguna venta ni consumo deja stock negativo.

### PT-02.4 ⬜ Alertas de stock mínimo

- **Base:** `public.stock_critico_erp()` lista los productos con disponible ≤ mínimo y sugiere comprar `máximo − disponible`.
- **Interfaz:** tarjeta en el dashboard y filtro «Bajo mínimo» en inventario, con botón para crear la orden de compra con las sugerencias.
- **Depende de:** PT-02.1
- **Hecho cuando:** un producto bajo el mínimo aparece en el dashboard.

---

## PT-05 · Transferencias entre almacenes

### PT-05.1 ⬜ Envío y recepción

- **Base:** `transferencias_erp` y sus líneas, con estados enviada → recibida (o recibida con diferencias). Al enviar sale del origen (11) a un almacén virtual «en tránsito»; al recibir entra al destino al mismo costo.
- **Test:** `scripts/transferencias.test.ts`: lo enviado no está disponible en el destino hasta confirmarlo.
- **Depende de:** PT-02.2
- **Hecho cuando:** el kardex de ambos almacenes muestra la transferencia con su documento.

### PT-05.2 ⬜ Pantalla y guía interna

- **Interfaz:** `inventario/transferencias/`: crear, listar por estado, recibir (marcando diferencias) y PDF de guía interna.
- **Depende de:** PT-05.1
- **Hecho cuando:** un usuario envía y otro recibe desde la pantalla.

---

## PT-06 · Conteo físico

### PT-06.1 ⬜ Toma de inventario

- **Base:** `conteos_erp` (almacén, categoría opcional, estado abierto → contado → aprobado o anulado) y sus líneas con el saldo teórico congelado al abrir.
- **Test:** abrir, registrar cantidades y ver las diferencias.
- **Depende de:** PT-01.3
- **Hecho cuando:** las diferencias se calculan contra el saldo del momento de apertura.

### PT-06.2 ⬜ Aprobación y ajuste

- **Base:** al aprobar (solo admin) se generan los movimientos 28 por cada diferencia, valorizados al promedio.
- **Test:** tras aprobar, el stock es igual a lo contado.
- **Depende de:** PT-06.1
- **Hecho cuando:** el kardex muestra los ajustes con el número de conteo.

### PT-06.3 ⬜ Pantalla con lector

- **Interfaz:** `inventario/conteos/`: captura rápida por código de barras o SKU (el lector actúa como teclado), lista de diferencias valorizadas, aprobar o anular.
- **Depende de:** PT-06.2
- **Hecho cuando:** se cuenta un almacén de prueba con el lector.

---

## PT-07 · Costo de ventas y utilidad

### PT-07.1 ⬜ Costo por venta

- **Base:** cada línea de venta guarda `costo_unitario` y `costo_total` (de PT-01.3); la venta suma su costo.
- **Depende de:** PT-01.3
- **Hecho cuando:** cada venta nueva tiene costo.

### PT-07.2 ⬜ Utilidad bruta en dashboard y resultados

- **Base:** `dashboard_erp` y `resultados_mensuales` agregan costo de ventas y utilidad bruta (ventas − costo) por mes; los servicios sin repuestos tienen costo 0 hasta PT-22.
- **Interfaz:** KPI y barra de utilidad en `resumen-erp.tsx`; columna en la exportación a Excel.
- **Test:** `dashboard-anio`: utilidad bruta del mes de prueba.
- **Depende de:** PT-07.1
- **Hecho cuando:** el dashboard muestra la utilidad bruta del mes.

### PT-07.3 ⬜ Formatos 12.1 y 13.1 en Excel

- **Interfaz:** en Reportes, exportar el Registro de Inventario Permanente en Unidades Físicas (12.1) y Valorizado (13.1) por periodo, con las columnas del formato SUNAT. Confirmar con el contador cuál está obligada a llevar la empresa.
- **Depende de:** PT-01.4
- **Hecho cuando:** el contador revisa un mes exportado y lo aprueba.

### PT-07.4 ⬜ Inventario valorizado

- **Base:** `inventario_valorizado_erp(p_fecha date)`: cantidad, promedio y valor por producto y almacén a una fecha.
- **Interfaz:** reporte y Excel; el diagnóstico compara su total con la suma del kardex.
- **Depende de:** PT-01.4
- **Hecho cuando:** el total coincide con el kardex a la misma fecha.

---

## PT-08 · Compras completas

### PT-08.1 ⬜ Orden de compra con aprobación

- **Base:** estados borrador → por aprobar → aprobada → recibida; sobre un monto configurable, solo admin aprueba.
- **Test:** `compras-erp`: un vendedor no aprueba una orden sobre el tope.
- **Depende de:** —
- **Hecho cuando:** una orden grande queda «por aprobar» hasta que el admin la aprueba.

### PT-08.2 ⬜ Recepción parcial

- **Base:** recibir parte de las líneas; la orden queda «recibida parcialmente» con el pendiente.
- **Depende de:** PT-08.1, PT-01.3
- **Hecho cuando:** dos recepciones parciales completan la orden y el stock suma bien.

### PT-08.3 ⬜ Devolución a proveedor

- **Base:** devolución desde una compra recibida: sale del stock (06) al costo de entrada y reduce la CxP o genera saldo a favor.
- **Depende de:** PT-01.3
- **Hecho cuando:** la devolución baja el stock y la deuda con el proveedor.

### PT-08.4 ⬜ CxP manual e historial de precios

- **Base:** registrar cuentas por pagar sin compra (servicios, alquiler), con vencimiento; consulta del último costo por proveedor y producto.
- **Interfaz:** en `cxp/` y en la ficha del producto.
- **Depende de:** —
- **Hecho cuando:** la CxP manual aparece en el listado con su vencimiento.

---

## PT-31 · Rol de almacén

### PT-31.1 ⬜ Rol y permisos

- **Base:** agregar `almacen` a los roles de `perfiles` y a `privado.rol_sistema()`; acceso a inventario, compras, proveedores y productos; sin caja, ventas ni facturación.
- **Interfaz:** menú filtrado (`src/lib/sistema/menu.ts`) y alta de usuarios con el nuevo rol.
- **Test:** `sistema-acceso`: el rol de almacén recibe una compra y no ve la caja.
- **Depende de:** PT-12.1
- **Hecho cuando:** un usuario de almacén trabaja sin ver dinero.
