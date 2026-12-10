# Almacén

Volver al [índice del manual](README.md).

El rol `almacen` consulta existencias y registra recepciones autorizadas, sin acceso a dinero ni costos. Gerencia (`admin`) crea y aprueba compras, administra costos y ajustes.

## 1. Consultar el stock

1. **Existencias del taller**: busca por nombre o marca. Muestra la cantidad por almacén.
2. **Kardex del taller** (desde Existencias): todos los movimientos (compra, venta, devolución, ajuste) con fecha, almacén y referencia. Filtra por producto o almacén.
3. Ambos listados tienen **Exportar a Excel** para el inventario físico.

## 2. Registrar un repuesto nuevo

Consulta **Repuestos e insumos**; solicita a administración el alta o corrección de nombre, categoría, marca, unidad, costo y precio. Las categorías las mantiene gerencia en **Configuración** → **Catálogos**.

## 3. Comprar (rol `admin`)

1. **Compras y proveedores** → **Registrar proveedor** si es nuevo (RUC de 11 dígitos).
2. **Nueva orden de compra**: proveedor, productos, cantidades y costos.
3. Cuando llega la mercadería, almacén o administración usa la **Recepción** autorizada: indica lo realmente recibido. El stock sube en ese momento y queda en el kardex.
4. Los pagos al proveedor se registran en **Pagos al proveedor**; lo pendiente aparece en **Cuentas por pagar**.
5. Para corregir: **Corregir productos, cantidades o costos** (antes de recibir) o **Anular orden** con motivo.

## 4. Ajustar el stock (rol `admin`)

Si el conteo físico no coincide, administración verifica la diferencia y registra la variación correspondiente con motivo. El ajuste queda como un movimiento más; no se borra nada.

## 5. Ventas y devoluciones

Las ventas descuentan el stock solas. Si un cliente devuelve un repuesto, la devolución se registra en la venta (**Devolución registrada**) y el stock vuelve a subir.
