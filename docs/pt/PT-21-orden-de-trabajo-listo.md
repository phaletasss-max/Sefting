# PT-21 · Orden de trabajo completa

| | |
|---|---|
| Estado | ✅ listo |
| Prioridad | Fase 3 · Taller |
| Zona | Zona 3 · Taller |
| Partes | 5 |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

Módulos: recepción, vehículos, órdenes de trabajo, salida y mantenimientos.

Código actual de la zona:

- Base: `20261202040630_0_taller.sql` (`visitas`, `ordenes_trabajo`, `actas`, `ingresar_visita`, `avanzar_visita`), `20261202040631_0_mantenimientos.sql`, `20261203000200_mantenimiento_desde_vehiculo.sql`, `20261203001200_repuestos_taller.sql`, `20261203002200_actas_revision.sql`, `20261203002300_entrega_con_saldo.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/taller/` (tablero, `vehiculo/[id]`, `visita/[id]`, `formulario-acta.tsx`), `actas/`, y el PDF en `src/lib/sistema/actas-pdf.ts`.
- Tests: `scripts/sistema-taller.test.ts`, `actas-revision.test.ts`, `sistema-mantenimiento.test.ts`, `registro-propietario.test.ts`.

Estados actuales de la visita: ingresado → cotizado → aprobado → en_proceso → listo → entregado.

## Partes

### PT-21.1 ✅ Número de OT desde el ingreso

- **Base:** la OT nace con el ingreso (no al aprobar) con número correlativo `OT-000001` (secuencia propia); las visitas existentes reciben número en orden de fecha. La OT guarda motivo de ingreso y problemas que reporta el cliente.
- **Interfaz:** el número se ve en la visita, el tablero, las actas y los PDF.
- **Test:** `sistema-taller`: dos ingresos tienen números consecutivos.
- **Depende de:** —
- **Hecho cuando:** toda visita tiene su número de OT.

- Adelanto documental: PDF de la orden existente con logo, RUC, marca de agua, placa y referencias reales. No inventa correlativo ni modifica roles. Falta secuencia propia, datos de diagnóstico, líneas y validación operativa.
- ✅ Hecho: migración `20261207020100_ot_numero_ingreso` (OT creada por trigger al ingresar, correlativo bajo bloqueo, visitas anteriores numeradas por fecha, `ingresar_visita_ot` y `actualizar_ingreso_ot` con motivo y problemas); número visible en tablero, visita, lista del mecánico, actas y PDF de la orden; test `scripts/orden-trabajo.test.ts`.

### PT-21.2 ✅ Estados completos

- **Base:** estados Pendiente, En diagnóstico, Esperando aprobación, Esperando repuestos, En reparación, Control de calidad, Terminado, Entregado y Cancelado, con sus transiciones válidas y el rol que puede hacer cada una. Mapear los estados actuales (ingresado → Pendiente, cotizado → Esperando aprobación, aprobado/en_proceso → En reparación, listo → Terminado). Cancelado libera reservas y exige motivo.
- **Test:** matriz de transiciones válidas e inválidas por rol.
- **Depende de:** PT-21.1
- **Hecho cuando:** el tablero muestra las columnas de los 9 estados.
- ✅ Hecho: migración `20261207020200_ot_estados` (estado de la OT sincronizado por trigger con la visita, `cambiar_estado_ot` con matriz por rol, `cancelar_ot` con motivo, `retirar_vehiculo_cancelado`, `tablero_taller_erp`); tablero con 9 columnas, botones de estado en la visita y en la vista del mecánico; test `scripts/orden-estados.test.ts`. Liberar reservas al cancelar queda para PT-04 (aún no hay reservas).

### PT-21.3 ✅ Bahía, fecha prometida y varios mecánicos

- **Base:** `bahias` (patio, bahía 1, bahía 2, elevador, lavado; editable en PT-11), `ubicacion` y `fecha_prometida` en la OT, y `ot_mecanicos` (varios por OT, uno responsable).
- **Interfaz:** asignación en la visita; tablero filtrable por bahía; alerta de OT vencidas (fecha prometida pasada).
- **Depende de:** PT-21.2
- **Hecho cuando:** el tablero muestra qué vehículo está en cada bahía.
- ✅ Hecho: migración `20261207020300_ot_bahias_mecanicos` (`bahias` con 5 ubicaciones y bahías exclusivas, `bahia_id` y `fecha_prometida` en la OT, `ot_mecanicos` con responsable y retiro sin borrar, `asignar_mecanicos_ot`, `ubicar_ot`, lectura del mecánico extendida a los asignados); asignación en la visita, tablero con ocupación y filtro por bahía y alerta de vencidas; test `scripts/orden-asignacion.test.ts`. La edición del catálogo de bahías queda para PT-11.

### PT-21.4 ✅ Línea de tiempo

- **Base:** `ot_eventos` (cambio de estado, asignación, cotización, cobro, nota) con usuario y hora, escrito por las funciones existentes.
- **Interfaz:** línea de tiempo en la visita.
- **Depende de:** PT-21.2
- **Hecho cuando:** cada cambio de la OT aparece en su línea de tiempo.

- Adelanto funcional: seguimiento cronológico de fechas existentes de visita, actas, cotización, orden y venta vigente, sin inventar aprobación ni eventos. Precarga descripción de cotización al asignar orden. Pendiente bitácora inmutable, actores y eventos adicionales.
- ✅ Hecho: migración `20261207020400_ot_eventos` (bitácora `ot_eventos` inmutable por trigger, escrita por triggers sobre orden, mecánicos, cotizaciones, cobros y actas; `agregar_nota_ot`; `nombres_actores_ot`; hechos anteriores cargados como históricos sin usuario); la visita muestra la línea de tiempo con usuario y hora (reemplaza el seguimiento calculado) y el mecánico agrega notas; test `scripts/orden-eventos.test.ts`.

### PT-21.5 ✅ Días en taller y vehículos sin recoger

- **Base:** días en taller por visita (desde el ingreso) y días desde que quedó Terminado sin recoger. Parámetro de días de gracia y, si el negocio lo decide, cobro de cochera por día (servicio del catálogo que se agrega a la venta con autorización).
- **Interfaz:** columna «Días» en el tablero, alerta de vehículos terminados sin recoger y aviso al cliente (PT-26). El acta de ingreso (PT-20) respalda el estado en que se dejó el vehículo.
- **Test:** una visita terminada hace más días que la gracia aparece en la alerta.
- **Depende de:** PT-21.2
- **Hecho cuando:** el tablero muestra cuántos días lleva cada vehículo y cuáles esperan ser recogidos.

- Adelanto funcional: tablero de abiertas separado de las últimas entregadas, antigüedad en días calendario Lima y aviso de pendientes de entrega. Límite visible de 120 abiertas; faltan fecha prometida, días desde finalización, gracia configurable y avisos.
- ✅ Hecho: migración `20261207020500_ot_dias_taller` (`parametros_taller` con días de gracia configurables por administración, `vehiculos_sin_recoger_erp`, tablero con días en taller y días sin recoger en días calendario de Lima); tablero con columna de días, alerta de terminados sin recoger y formulario de gracia; test `scripts/orden-dias.test.ts`. El cobro de cochera y el aviso al cliente (PT-26) quedan pendientes de decisión del negocio.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-21-orden-de-trabajo-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).
