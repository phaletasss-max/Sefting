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

- **Qué hace:** muestra cuándo vence la declaración de cada mes, avisa antes y anota cuándo se presentó.
- **Base (migración nueva):**
  - `vencimientos_tributarios_erp`: periodo, último dígito del RUC (o el grupo que indique el cronograma), fecha y fuente. Se carga por año y no se calcula. Administración confirma la carga con el nombre del contador, igual que en `parametros_tributarios`.
  - `declaraciones_presentadas_erp`: periodo, fecha, número de orden y quién lo anotó; se anula con motivo.
  - `proximos_vencimientos_erp()`: toma el último dígito del RUC de la empresa y devuelve los periodos sin presentar.
- **Interfaz:** Régimen → Calendario: pegar la tabla del año desde Excel, revisarla y confirmarla. El próximo vencimiento también se ve en Contabilidad y en General y declaración, con el botón «Ya la presenté».
- **Avisos:** en «Por hacer», 7 días antes y en rojo si venció. En el resumen diario por correo, 3 días antes. Si falta el cronograma del año, lo dice; no supone fechas.
- **Reglas:** solo el cronograma confirmado genera avisos. Un año cargado se corrige con otra carga y la anterior queda como historial.
- **Test:** la fecha corresponde al dígito del RUC; una tabla incompleta o con fechas fuera de orden se rechaza; sin confirmar no avisa; presentar un mes lo quita de la lista.
- **Decide el contador:** el cronograma que aplica y si la empresa está en el grupo de buenos contribuyentes.
- **Depende de:** PT-32
- **Hecho cuando:** el próximo vencimiento coincide con el cronograma de SUNAT.

### PT-36.3 🟨 Resumen diario por correo

- **Qué hace:** un correo por la mañana con ventas de ayer, caja sin cerrar y pendientes de la bandeja. Cada administrador lo activa o apaga.
- **Supabase:** migración nueva.
- **Depende de:** PT-36.1, PT-35.4
- **Hecho cuando:** llega un resumen al día y no llega si no hay nada que informar.

## Construido el 2026-12-23

- **36.1:** `/sistema/pendientes` (`src/lib/sistema/pendientes.ts`), sin SQL. Si una consulta falla, la pantalla dice cuál. Desde el 2026-12-24 incluye los correos sin confirmar.
- **36.1, completada en código el 2026-12-24:** comprobantes y notas rechazados o sin respuesta (solo producción y ventas vigentes; una nota rechazada deja de contar si otra posterior avanzó), compras por aprobar con su filtro en Compras, y gastos sin clasificar del mes anterior y el actual. Test: `scripts/por-revisar.test.ts`. Falta la revisión de cada rol con un usuario real.
- **36.3:** es el reporte «Resumen del día» de PT-35.3; comparte su migración, **sin aplicar**. No llega si no hay nada que informar.

## Al terminar este PT

Cuando todas sus partes estén ✅, renombra el archivo con `-listo.md` mediante `git mv`, cambia su estado y actualiza la tabla de [README.md](README.md).
