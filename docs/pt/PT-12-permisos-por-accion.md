# PT-12 · Permisos por acción

| | |
|---|---|
| Estado | ⬜ pendiente |
| Prioridad | Fase 5 · Administración y plataforma |
| Zona | Zona 6 · Administración y plataforma |
| Partes | 3 |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

Módulos: configuración, permisos, reportes y exportaciones, y operación del sistema.

Código actual de la zona:

- Base: `20261202040628_0_sistema_acceso.sql` (`perfiles`, roles, `auditoria`, `sedes`), `empresa` (en `20261201005120_catalogo_empresa.sql`), `20261203001300_diagnostico_erp.sql`, `20261203001600_dashboard_erp.sql`, `20261203002100_dashboard_anio.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/seguridad/`, `diagnostico/`, `dashboard/` (con `exportar/`), `reportes/`.
- Lógica: `src/lib/sistema/auth.ts` (`requireAccess`), `menu.ts`, `xlsx.ts`, `dashboard.ts`, `regimenes.ts`.
- Tests: `scripts/sistema-acceso.test.ts`, `diagnostico-erp.test.ts`, `dashboard-erp.test.ts`, `dashboard-anio.test.ts`.

## Partes

### PT-12.1 ✅ Matriz rol × acción

- **Base:** `permisos (rol, accion)` con acciones como `venta.anular`, `stock.ajustar`, `caja.reabrir`, `cotizacion.aprobar`, `entrega.autorizar`, `descuento.autorizar`; función `privado.puede(accion)` que reemplaza los `rol in (...)` en las funciones nuevas y, de a poco, en las existentes.
- **Test:** cada acción con un rol con y sin permiso.
- **Depende de:** —
- **Hecho cuando:** las funciones nuevas usan `privado.puede`.

### PT-12.2 ⬜ Pantalla de permisos

- **Interfaz:** en `seguridad/`, tabla editable de roles por acciones (solo admin); cada cambio queda en auditoría.
- **Depende de:** PT-12.1
- **Hecho cuando:** quitar un permiso a un rol se refleja de inmediato.

### PT-12.3 ✅ Intentos denegados en auditoría

- **Base:** registrar en `auditoria` los intentos rechazados de acciones sensibles (anular, ajustar, reabrir, autorizar).
- **Depende de:** PT-12.1
- **Hecho cuando:** un intento de anulación sin permiso aparece en la auditoría.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-12-permisos-por-accion-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).
