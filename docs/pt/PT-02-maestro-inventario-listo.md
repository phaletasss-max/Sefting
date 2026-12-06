# PT-02 · Maestro de inventario

| | |
|---|---|
| Estado | ✅ listo |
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

## Corrección del maestro existente

Alta de servicios corregida: los campos de marca/código omitidos por la pantalla ya no impiden guardar. El mapper validado se prueba contra el RPC real en PGlite. Exportación XLSX autenticada por tipo y búsqueda, hasta 2000 resultados, sin costos para vendedor/caja. No cambia stock ni permisos. PT-02.1 sigue pendiente de campos y SQL de inventario.

## Partes

### PT-02.1 ✅ Datos de inventario del producto

> Hecho: migración `20261207010500_inventario_producto` (columnas `unidad_sunat` con valor inicial deducido de la unidad libre, `stock_minimo`, `stock_maximo`, `ubicacion`, `permite_negativo`; `listar_productos_erp` las devuelve y `guardar_producto_erp` tiene una versión de 17 parámetros que valida unidad del catálogo y mínimo ≤ máximo; la de 12 sigue igual). Campos en `productos/formulario.tsx`. Test `maestros-productos`.

- **Base:** agregar a `productos`: `unidad_sunat` (NIU, GLL, KGM, LTR, MTR, ZZ…), `stock_minimo`, `stock_maximo`, `ubicacion` y `permite_negativo` (por defecto falso). Actualizar `listar_productos_erp` y el guardado del maestro.
- **Interfaz:** campos en el formulario de `productos/formulario.tsx`.
- **Test:** `maestros-productos`: se guardan y validan (mínimo ≤ máximo, unidad del catálogo).
- **Depende de:** —
- **Hecho cuando:** se editan desde la pantalla de productos.

### PT-02.2 ✅ Almacenes administrables

> Hecho: migración `20261207010700_almacenes` (tabla `almacenes` con código, nombre, sede, responsable y activo, auditada; carga los almacenes existentes; `crear_almacen_erp`, `editar_almacen_erp`, `cambiar_estado_almacen_erp` —no desactiva si tiene stock o es el último— y `listar_almacenes_erp`; `almacenes_stock_erp` devuelve los activos, que usan compras, ventas y ajustes). Pantalla `inventario/almacenes/`. Test `almacenes`.

- **Base:** tabla `public.almacenes (id, nombre, sede_id, responsable_id, activo)` con los almacenes que hoy salen de `almacenes_stock_erp`; funciones para crear, editar y desactivar (solo admin).
- **Interfaz:** sección en Configuración o en Inventario.
- **Depende de:** PT-01.2
- **Hecho cuando:** se crea un almacén nuevo y aparece en compras, ventas y ajustes.

### PT-02.3 ✅ Sin stock negativo

> Hecho: migración `20261207010800_sin_stock_negativo` (el registro de movimientos rechaza toda salida que deja saldo negativo con «Stock insuficiente de {producto} en {almacén}: hay {saldo}», salvo productos con `permite_negativo`; aplica a ventas, consumos y ajustes). Test `stock-negativo`.

- **Base:** `mover_stock_erp` rechaza una salida que deja saldo negativo, salvo `permite_negativo`, con el mensaje «Stock insuficiente de {producto} en {almacén}: hay {saldo}».
- **Test:** venta de mostrador de más unidades que el stock → rechazada.
- **Depende de:** PT-01.3, PT-02.1
- **Hecho cuando:** ninguna venta ni consumo deja stock negativo.

### PT-02.4 ✅ Alertas de stock mínimo

> Hecho: migración `20261207010600_stock_critico` (`stock_critico_erp()`, sugiere `máximo − disponible` o el mínimo si no hay máximo; costos solo para admin). Tarjeta `stock-critico.tsx` en el dashboard, filtro «Bajo mínimo» en inventario y botón que abre la orden de compra con las sugerencias (`compras?sugeridas=1`). Test `stock-critico`.

- **Base:** `public.stock_critico_erp()` lista los productos con disponible ≤ mínimo y sugiere comprar `máximo − disponible`.
- **Interfaz:** tarjeta en el dashboard y filtro «Bajo mínimo» en inventario, con botón para crear la orden de compra con las sugerencias.
- **Depende de:** PT-02.1
- **Hecho cuando:** un producto bajo el mínimo aparece en el dashboard.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-02-maestro-inventario-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).
