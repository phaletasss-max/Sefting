# PT-36 · Pendientes y avisos internos

|           |                         |
| --------- | ----------------------- |
| Estado    | 🟨 en curso             |
| Prioridad | Fase 6 · Automatización |
| Partes    | 3                       |

Índice y orden de trabajo: [README.md](README.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

- Hoy los avisos están repartidos en el dashboard: `seguimiento-cotizaciones.tsx`, `stock-critico.tsx`, `topes-regimen.tsx`, `alertas-fiscales.tsx`; CxC, CxP y recordatorios tienen su propia pantalla.
- Funciones que se reutilizan: `stock_critico_erp`, `alertas_vehiculos`, `mantenimientos_por_avisar_erp`, `reporte_cxp_erp`, `control_contable_erp`, `obligaciones_empresa_erp`.

## Partes

### PT-36.1 🟨 Bandeja «Por hacer»

- **Qué hace:** una lista por rol con lo urgente primero: cotizaciones por vencer, cobros y pagos vencidos, stock crítico, mantenimientos por avisar, comprobantes sin emitir, gastos sin clasificar y mes por cerrar. Cada fila lleva a donde se resuelve.
- **Supabase:** no necesita cambios.
- **Depende de:** —
- **Hecho cuando:** cada usuario ve solo lo que su rol puede resolver.

### PT-36.2 ⬜ Calendario tributario

- **Qué hace:** muestra cuándo vence la declaración del mes y avisa antes. Los plazos se copian del cronograma oficial de cada año; no se calculan.
- **Supabase:** migración nueva. Tabla anual por último dígito del RUC, cargada y confirmada por el administrador.
- **Depende de:** PT-32
- **Hecho cuando:** el próximo vencimiento coincide con el cronograma de SUNAT.

### PT-36.3 🟨 Resumen diario por correo

- **Qué hace:** un correo por la mañana con ventas de ayer, caja sin cerrar y pendientes de la bandeja. Cada administrador lo activa o apaga.
- **Supabase:** migración nueva.
- **Depende de:** PT-36.1, PT-35.4
- **Hecho cuando:** llega un resumen al día y no llega si no hay nada que informar.

## Construido el 2026-12-23

- **36.1:** `/sistema/pendientes` (`src/lib/sistema/pendientes.ts`), sin SQL. Si una consulta falla, la pantalla dice cuál. No incluye todavía comprobantes rechazados por SUNAT ni compras por aprobar.
- **36.3:** es el reporte «Resumen del día» de PT-35.3; comparte su migración, **sin aplicar**. No llega si no hay nada que informar.

## Al terminar este PT

Cuando todas sus partes estén ✅, renombra el archivo con `-listo.md` mediante `git mv`, cambia su estado y actualiza la tabla de [README.md](README.md).
