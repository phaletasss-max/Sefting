# PT-06 · Conteo físico

| | |
|---|---|
| Estado | 🟨 en curso |
| Prioridad | Fase 2 · Inventario, kardex y costo |
| Zona | Zona 1 · Almacén |
| Partes | 3 |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

Módulos: inventario, kardex, compras y proveedores. Estándar: [ESTANDAR_ERP.md § 3 y § 4](../ESTANDAR_ERP.md#3-estándar-de-inventario).

Código actual de la zona:

- Base: `supabase/migrations/20261203000500_stock_operativo.sql` (`movimientos_stock_erp`, `stock_operativo_saldos`, `privado.mover_stock_erp`, `kardex_stock_erp`, `ajustar_stock_erp`), `20261203000600_compras_erp.sql`, `20261201005120_catalogo_empresa.sql` (`productos`, `existencias`), `20261203001500_maestros_productos.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/inventario/` (stock y `kardex/`), `compras/`, `cxp/`, `productos/`.
- Tests: `scripts/stock-operativo.test.ts`, `scripts/compras-erp.test.ts`, `scripts/maestros-productos.test.ts`.

Hoy el stock es el saldo importado (`existencias.fisico`) más `stock_operativo_saldos.ajuste_neto`, y los movimientos no guardan costo.

## Partes

### PT-06.1 ✅ Toma de inventario

> Hecho: migración `20261207011300_conteo_fisico` (`conteos_erp` y `conteo_lineas_erp` auditadas, un conteo en curso por almacén; `abrir_conteo_erp` congela saldo y promedio; `registrar_conteo_erp` por código interno, SKU o código de barras, sumando lecturas o reemplazando; `cerrar_conteo_erp` exige contar todo o confirmar cero; `anular_conteo_erp` solo admin; `conteo_diferencias_erp` con valor solo para admin). Test `conteo-fisico`.

- **Base:** `conteos_erp` (almacén, categoría opcional, estado abierto → contado → aprobado o anulado) y sus líneas con el saldo teórico congelado al abrir.
- **Test:** abrir, registrar cantidades y ver las diferencias.
- **Depende de:** PT-01.3
- **Hecho cuando:** las diferencias se calculan contra el saldo del momento de apertura.

### PT-06.2 ✅ Aprobación y ajuste

> Hecho: migración `20261207011400_aprobar_conteo` (`aprobar_conteo_erp`, solo admin y con la captura cerrada: un movimiento 28 por diferencia, valorizado al promedio, sin duplicar si se repite; el kardex muestra «Conteo CI-n»). Test `conteo-aprobacion`.

- **Base:** al aprobar (solo admin) se generan los movimientos 28 por cada diferencia, valorizados al promedio.
- **Test:** tras aprobar, el stock es igual a lo contado.
- **Depende de:** PT-06.1
- **Hecho cuando:** el kardex muestra los ajustes con el número de conteo.

### PT-06.3 🟨 Pantalla con lector

> Implementado: `inventario/conteos/` (abrir por almacén o categoría, lista de conteos) e `inventario/conteos/[id]` (captura con foco automático que suma cada lectura del lector, diferencias valorizadas solo para admin, cerrar, aprobar y anular). Test `conteo-resumen`. Queda 🟨 hasta contar un almacén de prueba con el lector físico (revisión manual en un Supabase de pruebas).

- **Refuerzo:** captura con validación compartida, ceros iniciales preservados, bloqueo de envíos simultáneos en la interfaz, conservación de datos al rechazo y bloqueo ante respuesta incierta. No reintenta automáticamente el RPC acumulativo. Prueba del adaptador contra PGlite y casos de error. Falta lector físico y recorrido autenticado.

- **Integración candidata:** el RPC idempotente guarda la respuesta por solicitud, operador y datos. La interfaz conserva UUID y entrada en sessionStorage de la pestaña antes del envío, permite recuperar y repetir la misma solicitud y exige verificación explícita antes de descartarla. Pendiente CI y prueba autenticada con lector físico. No se marca como cerrado.

- **Interfaz:** `inventario/conteos/`: captura rápida por código de barras o SKU (el lector actúa como teclado), lista de diferencias valorizadas, aprobar o anular.
- **Depende de:** PT-06.2
- **Hecho cuando:** se cuenta un almacén de prueba con el lector.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-06-conteo-fisico-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).
