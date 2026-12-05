# PT-23 · Control de calidad y repuestos reemplazados

| | |
|---|---|
| Estado | ✅ listo |
| Prioridad | Fase 3 · Taller |
| Zona | Zona 3 · Taller |
| Partes | 2 |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

Módulos: recepción, vehículos, órdenes de trabajo, salida y mantenimientos.

Código actual de la zona:

- Base: `20261202040630_0_taller.sql` (`visitas`, `ordenes_trabajo`, `actas`, `ingresar_visita`, `avanzar_visita`), `20261202040631_0_mantenimientos.sql`, `20261203000200_mantenimiento_desde_vehiculo.sql`, `20261203001200_repuestos_taller.sql`, `20261203002200_actas_revision.sql`, `20261203002300_entrega_con_saldo.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/taller/` (tablero, `vehiculo/[id]`, `visita/[id]`, `formulario-acta.tsx`), `actas/`, y el PDF en `src/lib/sistema/actas-pdf.ts`.
- Tests: `scripts/sistema-taller.test.ts`, `actas-revision.test.ts`, `sistema-mantenimiento.test.ts`, `registro-propietario.test.ts`.

Estados actuales de la visita: ingresado → cotizado → aprobado → en_proceso → listo → entregado.

## Partes

### PT-23.1 ✅ Checklist de calidad

- **Base:** plantilla editable de puntos de control (en PT-11); una OT no pasa a Terminado sin el checklist completo y firmado por quien controla.
- **Depende de:** PT-21.2
- **Hecho cuando:** pasar a Terminado sin checklist se rechaza.
- ✅ Hecho: migración `20261207020700_ot_control_calidad` (plantilla `control_calidad_puntos` con 8 puntos iniciales y `guardar_punto_calidad` solo para administración; `ot_controles_calidad` inmutable con resultado, puntos, notas y firmante; `registrar_control_calidad` para administración o ventas: aprobado termina la orden, observado la devuelve a reparación con lo que hay que corregir; un trigger rechaza pasar la visita a «listo» sin control aprobado vigente); formulario en la visita y pantalla `taller/calidad` para la plantilla (la configuración general sigue en PT-11); test `scripts/orden-calidad.test.ts`.

### PT-23.2 ✅ Piezas retiradas

- **Base:** `ot_piezas_retiradas` (descripción, cantidad, si el cliente se las lleva).
- **Interfaz:** registro en la OT; el acta de salida (`actas-pdf.ts`) las lista.
- **Depende de:** PT-21.1
- **Hecho cuando:** el acta de salida muestra las piezas retiradas.
- ✅ Hecho: migración `20261207020600_ot_piezas_retiradas` (`ot_piezas_retiradas` con cantidad, unidad, si el cliente se la lleva y anulación con motivo; `registrar_pieza_retirada` para administración, ventas o el mecánico asignado; `anular_pieza_retirada`; ambas dejan nota en la línea de tiempo y se bloquean tras la salida); registro en la visita y en la vista del mecánico; las actas de salida detallada y compacta listan las piezas vigentes; test `scripts/orden-piezas.test.ts`.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-23-control-de-calidad-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).
