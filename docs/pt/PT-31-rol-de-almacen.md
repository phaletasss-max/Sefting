# PT-31 · Rol de almacén

| | |
|---|---|
| Estado | ⬜ pendiente |
| Prioridad | Fase 5 · Administración y plataforma |
| Zona | Zona 1 · Almacén |
| Partes | 1 |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

Módulos: inventario, kardex, compras y proveedores. Estándar: [ESTANDAR_ERP.md § 3 y § 4](../ESTANDAR_ERP.md#3-estándar-de-inventario).

Código actual de la zona:

- Base: `supabase/migrations/20261203000500_stock_operativo.sql` (`movimientos_stock_erp`, `stock_operativo_saldos`, `privado.mover_stock_erp`, `kardex_stock_erp`, `ajustar_stock_erp`), `20261203000600_compras_erp.sql`, `20261201005120_catalogo_empresa.sql` (`productos`, `existencias`), `20261203001500_maestros_productos.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/inventario/` (stock y `kardex/`), `compras/`, `cxp/`, `productos/`.
- Tests: `scripts/stock-operativo.test.ts`, `scripts/compras-erp.test.ts`, `scripts/maestros-productos.test.ts`.

Hoy el stock es el saldo importado (`existencias.fisico`) más `stock_operativo_saldos.ajuste_neto`, y los movimientos no guardan costo.

## Partes

### PT-31.1 ⬜ Rol y permisos

- **Base:** agregar `almacen` a los roles de `perfiles` y a `privado.rol_sistema()`; acceso a inventario, compras, proveedores y productos; sin caja, ventas ni facturación.
- **Interfaz:** menú filtrado (`src/lib/sistema/menu.ts`) y alta de usuarios con el nuevo rol.
- **Test:** `sistema-acceso`: el rol de almacén recibe una compra y no ve la caja.
- **Depende de:** PT-12.1
- **Hecho cuando:** un usuario de almacén trabaja sin ver dinero.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-31-rol-de-almacen-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).
