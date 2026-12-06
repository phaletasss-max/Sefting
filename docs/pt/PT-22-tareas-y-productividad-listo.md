# PT-22 · Tareas y productividad

| | |
|---|---|
| Estado | ✅ listo |
| Prioridad | Fase 3 · Taller |
| Zona | Zona 3 · Taller |
| Partes | 3 |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

Módulos: recepción, vehículos, órdenes de trabajo, salida y mantenimientos.

Código actual de la zona:

- Base: `20261202040630_0_taller.sql` (`visitas`, `ordenes_trabajo`, `actas`, `ingresar_visita`, `avanzar_visita`), `20261202040631_0_mantenimientos.sql`, `20261203000200_mantenimiento_desde_vehiculo.sql`, `20261203001200_repuestos_taller.sql`, `20261203002200_actas_revision.sql`, `20261203002300_entrega_con_saldo.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/taller/` (tablero, `vehiculo/[id]`, `visita/[id]`, `formulario-acta.tsx`), `actas/`, y el PDF en `src/lib/sistema/actas-pdf.ts`.
- Tests: `scripts/sistema-taller.test.ts`, `actas-revision.test.ts`, `sistema-mantenimiento.test.ts`, `registro-propietario.test.ts`.

Estados actuales de la visita: ingresado → cotizado → aprobado → en_proceso → listo → entregado.

## Partes

### PT-22.1 ✅ Tareas con tiempo estándar

- **Base:** `ot_tareas` (descripción, servicio del catálogo, mecánico, tiempo estándar en minutos, estado). El catálogo de servicios guarda su tiempo estándar.
- **Depende de:** PT-21.3
- **Hecho cuando:** una OT tiene tareas con tiempo estimado.
- ✅ Hecho: migración `20261207020800_ot_tareas` (`tiempos_estandar` por servicio del catálogo en tabla propia, fijado por administración con `fijar_tiempo_estandar`; `ot_tareas` con servicio, mecánico asignado a la orden, minutos estándar y estado; `agregar_tarea_ot` copia nombre y tiempo del servicio; `actualizar_tarea_ot`; `anular_tarea_ot` con motivo; notas en la línea de tiempo); tareas en la visita y pantalla `taller/tiempos`; test `scripts/orden-tareas.test.ts`.

### PT-22.2 ✅ Cronómetro por mecánico

- **Base:** `ot_tiempos` (tarea, mecánico, inicio, fin); un mecánico tiene a lo sumo un cronómetro activo; pausar cierra el tramo.
- **Interfaz:** botones iniciar, pausar y terminar en la vista del mecánico (`taller/`), pensados para celular.
- **Test:** un segundo inicio con uno activo se rechaza.
- **Depende de:** PT-22.1
- **Hecho cuando:** el mecánico registra el tiempo de una tarea desde el celular.
- ✅ Hecho: migración `20261207020900_ot_tiempos` (`ot_tiempos` con un solo cronómetro activo por mecánico por índice único parcial, tramos que solo se cierran una vez y nunca se borran; `iniciar_tarea_ot`, `pausar_tarea_ot`, `terminar_tarea_ot` y `mis_tareas_erp`; los cronómetros se cierran solos si la orden sale de diagnóstico o reparación); «Mis tareas» con botones grandes y reloj en vivo en la vista del mecánico; test `scripts/orden-tiempos.test.ts`.

### PT-22.3 ✅ Reporte de productividad

- **Base y pantalla:** horas reales contra estimadas por mecánico, por mes y por servicio; costo de mano de obra si se configura un costo por hora (alimenta la utilidad de PT-07).
- **Depende de:** PT-22.2
- **Hecho cuando:** el reporte muestra la eficiencia de cada mecánico en el mes.
- ✅ Hecho: migración `20261207021000_ot_productividad` (`costo_hora_mano_obra` en `parametros_taller` con `actualizar_costo_hora_taller`; `productividad_taller_erp(mes)` solo para administración: horas estándar contra reales por mecánico y por servicio de las tareas terminadas en el mes de Lima, el estándar de una tarea compartida se reparte según el tiempo de cada mecánico, tareas sin tiempo aparte, y costo de mano de obra si hay costo por hora); pantalla `taller/productividad`; test `scripts/orden-productividad.test.ts`. Llevar ese costo a la utilidad queda para PT-07.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-22-tareas-y-productividad-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).
