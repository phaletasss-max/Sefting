# PT-30 · App del mecánico

| | |
|---|---|
| Estado | ⬜ pendiente |
| Prioridad | Fase 5 · Administración y plataforma |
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

### PT-30.1 ⬜ Instalable (PWA)

- **Base:** `manifest.webmanifest`, íconos, service worker con caché de la vista del mecánico.
- **Depende de:** PT-22.2
- **Hecho cuando:** se instala en Android y abre sus OT.

### PT-30.2 ⬜ Sin conexión

- **Interfaz:** cola local (IndexedDB) para avances, tiempos y fotos; se sincroniza al volver la señal y avisa de conflictos.
- **Depende de:** PT-30.1, PT-16.1
- **Hecho cuando:** un avance registrado sin señal aparece al reconectarse.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-30-app-del-mecanico-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).
