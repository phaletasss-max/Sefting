# Paquetes de trabajo (PT) por zona

Fecha: 2026-12-04 · Estándar que los origina: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Avance: [PLAN_ERP.md](../PLAN_ERP.md) · Cómo trabajar en el repo: [AGENTS.md](../../AGENTS.md)

Cada PT está dividido en **partes**. Una parte es el trabajo de una sesión: se programa, se prueba y se valida sola, con su propio commit. No se empieza una parte sin terminar y validar la anterior de la que depende.

## Zonas

| Zona | Archivo | Módulos | PT |
|---|---|---|---|
| 1 · Almacén | [01-almacen.md](01-almacen.md) | Inventario, kardex, compras, proveedores | PT-01, PT-02, PT-05, PT-06, PT-07, PT-08, PT-31 |
| 2 · Comercial | [02-comercial.md](02-comercial.md) | Cotizaciones, ventas, descuentos, clientes | PT-03, PT-04, PT-09, PT-15, PT-29, PT-27 (cliente) |
| 3 · Taller | [03-taller.md](03-taller.md) | Recepción, vehículos, OT, salida, mantenimientos | PT-16, PT-17, PT-20 ✅, PT-21, PT-22, PT-23, PT-27 (vehículo), PT-30 |
| 4 · Caja y facturación | [04-caja-facturacion.md](04-caja-facturacion.md) | Caja, cobros, crédito, SUNAT | PT-10, PT-14, PT-19, PT-28 |
| 5 · Cliente y comunicación | [05-cliente-comunicacion.md](05-cliente-comunicacion.md) | Aprobación en línea, portal, WhatsApp | PT-24, PT-25, PT-26 |
| 6 · Administración y plataforma | [06-administracion.md](06-administracion.md) | Configuración, permisos, reportes, operación | PT-11, PT-12, PT-13, PT-18 |

## Orden recomendado

1. **Almacén:** PT-01 (kardex valorizado) → PT-02 (maestro de inventario). Todo lo demás de inventario, cotizaciones y utilidad depende de esto.
2. **Comercial:** PT-03 (cotizaciones con líneas) → PT-04 (reservas y consumo).
3. **Almacén:** PT-07 (costo de ventas y utilidad). Con esto cotizaciones, inventario y kardex quedan al estándar.
4. **Taller:** PT-21 (OT completa) → PT-22 (tareas y productividad) → PT-23 (calidad).
5. **Cliente:** PT-24 (aprobación en línea) → PT-25 (portal) → PT-26 (WhatsApp).
6. El resto en paralelo, respetando la columna «Depende de» de cada parte.

## Cómo se trabaja una parte

1. Lee la parte completa y las que menciona en «Depende de». Comprueba en el código que siguen como se describen.
2. Crea la migración con la fecha y un número mayor que la última de `supabase/migrations` (por ejemplo `20261204000100_kardex_valorizado.sql`). Nunca modifiques una migración ya aplicada en producción: corrige con una nueva.
3. Escribe o amplía el test indicado en `scripts/*.test.ts` (PGlite con los roles simulados; ver `scripts/actas-revision.test.ts` como modelo).
4. Haz la interfaz en `src/app/(sistema)/sistema/(panel)/...` siguiendo los patrones del módulo.
5. Valida: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`, y la revisión manual que pide la parte.
6. Agrega la fila de la migración en `supabase/diagnostico-migraciones.sql` y genera el SQL de producción con `scripts/sql-produccion.mjs`. Pruébalo sobre una base con las migraciones anteriores.
7. Marca la parte como ✅ en su archivo, actualiza el porcentaje del módulo en `docs/PLAN_ERP.md` y haz **un commit por parte** con un mensaje en español que diga qué hace.
8. Antes de publicar en producción, el responsable aplica el SQL en Supabase y confirma con el diagnóstico.

## Estados

⬜ pendiente · 🟨 en curso · ✅ hecho y validado · ⏸ en espera de una decisión del negocio

## Resumen de partes

| Zona | Partes | ✅ |
|---|---:|---:|
| 1 · Almacén | 23 | 0 |
| 2 · Comercial | 19 | 0 |
| 3 · Taller | 22 | 2 |
| 4 · Caja y facturación | 14 | 0 |
| 5 · Cliente y comunicación | 9 | 0 |
| 6 · Administración y plataforma | 15 | 0 |
| **Total** | **102** | **2** |
