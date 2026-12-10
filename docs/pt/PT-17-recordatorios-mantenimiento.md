# PT-17 · Recordatorios de mantenimiento

| | |
|---|---|
| Estado | 🟨 en curso |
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

### PT-17.1 ✅ Programar al entregar

- **Base:** al registrar la salida, proponer el siguiente mantenimiento por fecha o kilometraje según el servicio (cambio de aceite a 5 000 km, etc.).
- **Depende de:** —
- **Hecho cuando:** la entrega deja programado el siguiente mantenimiento.
- **✅ 2026-12-05:** migración `20261207030700_mantenimiento_al_entregar` (`intervalos_mantenimiento` con `guardar_intervalo_mantenimiento` solo admin; `propuesta_mantenimiento(visita)` compara palabras clave con la orden y la cotización aprobada; `entregar_visita_evidencia` programa el mantenimiento en la misma transacción). Solo se carga el intervalo del PT (aceite cada 5 000 km); el taller define los demás en Taller → Intervalos de mantenimiento. Test en `mantenimiento-entrega.test.ts`.

### PT-17.2 🟨 Aviso al cliente

- **Base:** lista diaria de mantenimientos por avisar; el envío usa las plantillas de PT-26.
- **Depende de:** PT-26.1
- **Hecho cuando:** el cliente recibe el recordatorio y queda registrado.
- **Avance 2026-12-07:** migración `20261207103400_recordatorios_mantenimiento`: `mantenimientos_por_avisar_erp(días)` (programados que vencen en el plazo o cuyo kilometraje ya se alcanzó, mismo criterio que `alertas_vehiculos`; propietario vigente, su WhatsApp y el último aviso) y `registrar_aviso_mantenimiento_erp` (solo programados; guarda en `mensajes_cliente` con la plantilla «recordatorio_mantenimiento»). Pantalla Taller → Recordatorios de mantenimiento (hoy, 7, 15 o 30 días) con botón wa.me por cliente; acceso desde «Vencimientos y mantenimientos» del tablero para admin y ventas. Test en `mensajes-cliente`. Pendiente recorrido autenticado; el envío automático depende de PT-26.4 (⏸).

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-17-recordatorios-mantenimiento-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).

Corrección 2026-12-10: la columna «Último intento» refleja la apertura registrada, no la entrega del recordatorio. El estado de envío manual es `no_confirmado`; sigue pendiente comprobar la recepción real y PT-26.4.
