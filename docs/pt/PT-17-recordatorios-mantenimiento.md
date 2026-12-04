# PT-17 · Recordatorios de mantenimiento

| | |
|---|---|
| Estado | ⬜ pendiente |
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

### PT-17.1 ⬜ Programar al entregar

- **Base:** al registrar la salida, proponer el siguiente mantenimiento por fecha o kilometraje según el servicio (cambio de aceite a 5 000 km, etc.).
- **Depende de:** —
- **Hecho cuando:** la entrega deja programado el siguiente mantenimiento.

### PT-17.2 ⬜ Aviso al cliente

- **Base:** lista diaria de mantenimientos por avisar; el envío usa las plantillas de PT-26.
- **Depende de:** PT-26.1
- **Hecho cuando:** el cliente recibe el recordatorio y queda registrado.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-17-recordatorios-mantenimiento-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).
