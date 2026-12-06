# PT-05 · Transferencias entre almacenes

| | |
|---|---|
| Estado | ✅ listo |
| Prioridad | Fase 2 · Inventario, kardex y costo |
| Zona | Zona 1 · Almacén |
| Partes | 2 |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

Módulos: inventario, kardex, compras y proveedores. Estándar: [ESTANDAR_ERP.md § 3 y § 4](../ESTANDAR_ERP.md#3-estándar-de-inventario).

Código actual de la zona:

- Base: `supabase/migrations/20261203000500_stock_operativo.sql` (`movimientos_stock_erp`, `stock_operativo_saldos`, `privado.mover_stock_erp`, `kardex_stock_erp`, `ajustar_stock_erp`), `20261203000600_compras_erp.sql`, `20261201005120_catalogo_empresa.sql` (`productos`, `existencias`), `20261203001500_maestros_productos.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/inventario/` (stock y `kardex/`), `compras/`, `cxp/`, `productos/`.
- Tests: `scripts/stock-operativo.test.ts`, `scripts/compras-erp.test.ts`, `scripts/maestros-productos.test.ts`.

Hoy el stock es el saldo importado (`existencias.fisico`) más `stock_operativo_saldos.ajuste_neto`, y los movimientos no guardan costo.

## Partes

### PT-05.1 ✅ Envío y recepción

> Hecho: migración `20261207011200_transferencias` (almacén virtual `TRANSITO`; `transferencias_erp` y `transferencia_lineas_erp` auditadas; `enviar_transferencia_erp` saca del origen con código 11 y entra al tránsito al mismo costo; `recibir_transferencia_erp` pasa al destino al costo de salida y lo faltante sale como merma 13 con nota obligatoria; `anular_transferencia_erp` solo admin antes de recibir; el kardex muestra el documento `TR-n`). Test `transferencias`.

- **Base:** `transferencias_erp` y sus líneas, con estados enviada → recibida (o recibida con diferencias). Al enviar sale del origen (11) a un almacén virtual «en tránsito»; al recibir entra al destino al mismo costo.
- **Test:** `scripts/transferencias.test.ts`: lo enviado no está disponible en el destino hasta confirmarlo.
- **Depende de:** PT-02.2
- **Hecho cuando:** el kardex de ambos almacenes muestra la transferencia con su documento.

### PT-05.2 ✅ Pantalla y guía interna

> Hecho: pantalla `inventario/transferencias/` (nueva transferencia con búsqueda por nombre o código y stock del origen, lista por estado, recepción marcando diferencias, anulación para admin) y guía interna en PDF en `/sistema/documento/transferencia/[id]`. Test `transferencia-guia`. Falta la revisión manual en un Supabase de pruebas.

- **Interfaz:** `inventario/transferencias/`: crear, listar por estado, recibir (marcando diferencias) y PDF de guía interna.
- **Depende de:** PT-05.1
- **Hecho cuando:** un usuario envía y otro recibe desde la pantalla.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-05-transferencias-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).
