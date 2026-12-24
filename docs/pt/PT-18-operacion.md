# PT-18 · Operación

| | |
|---|---|
| Estado | 🟨 en curso |
| Prioridad | Fase 5 · Administración y plataforma |
| Zona | Zona 6 · Administración y plataforma |
| Partes | 5 |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

Módulos: configuración, permisos, reportes y exportaciones, y operación del sistema.

Código actual de la zona:

- Base: `20261202040628_0_sistema_acceso.sql` (`perfiles`, roles, `auditoria`, `sedes`), `empresa` (en `20261201005120_catalogo_empresa.sql`), `20261203001300_diagnostico_erp.sql`, `20261203001600_dashboard_erp.sql`, `20261203002100_dashboard_anio.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/seguridad/`, `diagnostico/`, `dashboard/` (con `exportar/`), `reportes/`.
- Lógica: `src/lib/sistema/auth.ts` (`requireAccess`), `menu.ts`, `xlsx.ts`, `dashboard.ts`, `regimenes.ts`.
- Tests: `scripts/sistema-acceso.test.ts`, `diagnostico-erp.test.ts`, `dashboard-erp.test.ts`, `dashboard-anio.test.ts`.

## Partes

### PT-18.1 🟨 Rama de producción fija

- **Tarea:** en Vercel, fijar la rama de producción (hoy se promueve a mano con 2FA) y proteger la rama en GitHub con revisión obligatoria.
- **Depende de:** decisión del responsable del proyecto ⏸
- **Hecho cuando:** un merge a la rama de producción publica solo.
- **Avance 2026-12-14:** decidido: `main` es la única rama y es producción (sefting.vercel.app); las demás quedaron como tags `archivo/*`. Falta que el responsable cambie en Vercel el Branch Tracking de Production a `main` (hoy apunta a `feat/sistema-fase-2`, ya borrada); mientras tanto se publica a mano.
- **Avance 2026-12-19:** comprobado: producción sigue `main` y cada push se publica solo. Falta decidir la protección de la rama en GitHub, porque hoy se trabaja directo en `main`.

### PT-18.2 ⏸ Respaldo verificado

- **Tarea:** confirmar el respaldo diario del plan de Supabase (o programar un `pg_dump` cifrado fuera de Supabase) y hacer una restauración de prueba en un proyecto aparte.
- **Depende de:** —
- **Hecho cuando:** existe una restauración de prueba documentada con fecha.
- **Avance:** procedimiento escrito en `docs/manual/operacion.md` (confirmar respaldos del plan, `pg_dump` cifrado opcional, restauración en un proyecto aparte, verificación con el diagnóstico y tabla para anotar la fecha). Falta que el responsable haga la restauración con su acceso a Supabase y la anote.

### PT-18.3 ✅ CI en GitHub

- **Tarea:** GitHub Actions que corre `npm test`, `npm run typecheck`, `npm run lint` y `npm run build` en cada push y pull request.
- **Depende de:** —
- **Hecho cuando:** un pull request muestra los cuatro chequeos en verde.
- **Hecho:** `.github/workflows/ci.yml` (Node 22, `npm ci`, `npm test`, `next typegen`, `npm run typecheck`, `npm run lint`, `npm run build`) en cada push y pull request, sin secretos; el build se verificó sin variables de entorno. El verde en GitHub se ve en el primer push; exigirlo en la rama está en `docs/manual/operacion.md`.

### PT-18.4 🟨 Monitoreo de errores

- **Tarea:** registro de errores del servidor (Vercel Observability o un servicio externo) con alerta al responsable.
- **Depende de:** —
- **Hecho cuando:** un error forzado en un preview llega como alerta.
- **Avance:** `src/instrumentation.ts` registra cada error no controlado del servidor como línea `[sefting-error] {...}` sin datos de la solicitud (helper `src/lib/sistema/registro-errores.ts`, test `scripts/registro-errores.test.ts`); procedimiento de alerta en `docs/manual/operacion.md`. Falta configurar la alerta en Vercel (cuenta del responsable) y probarla en un preview.

### PT-18.5 🟨 Manual de usuario y datos de ejemplo

- **Tarea:** manual corto por rol (recepción, mecánico, caja, almacén, gerencia) en `docs/manual/` con capturas; script de datos de ejemplo para un Supabase de pruebas (nunca producción).
- **Depende de:** —
- **Hecho cuando:** una persona nueva registra un ingreso y una venta solo con el manual.
- **Avance:** manual por rol en `docs/manual/` (recepción, mecánico, caja, almacén, gerencia y operación) y `supabase/datos-ejemplo.sql` con datos ficticios para un proyecto de pruebas (se niega a correr sin confirmación o en una base con datos reales; test `scripts/datos-ejemplo.test.ts`). Faltan las capturas (requieren un proyecto de pruebas publicado) y la prueba con una persona nueva.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-18-operacion-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).

### Monitoreo candidato (2026-12-10)

Se elimina del registro el mensaje, digest y path de solicitud; se conserva plantilla estática de ruta, tipo, método y clase de error permitida. Webhook genérico opt-in, HTTPS, sin redirecciones ni datos de cliente, 2.5 s de límite y una tentativa por minuto por instancia. Se mantiene deshabilitado por defecto. Pendiente CI y recepción real verificada en preview; no se cierra el PT.

### Ensayo de restauración candidato (2026-12-10)

Workflow `restauracion.yml` ejecuta PostgreSQL 17 efímero sin red, aplica migraciones y datos ficticios, crea un pg_dump custom y restaura en otra BD del mismo contenedor. Compara diagnóstico, huellas de cuatro tablas y ACL/RLS del archivo fiscal y cola de servicio. No exporta datos de producción ni conserva artefactos. Pendiente ejecución CI y restauración real separada de un respaldo autorizado; Storage real y Auth gestionado no se simulan más allá del esquema de fixture. No cierre oficial.

### Capacitación candidata (2026-12-10)

Guía interactiva por rol accesible desde menú y Mi cuenta, con pasos, comprobaciones y enlaces. Actualización de manuales para diagnóstico, calidad, almacén y emisión por admin. Guion de aceptación en `docs/manual/aceptacion.md`; test de cobertura por rol. Pendiente CI, capturas y recorrido de una persona nueva autenticada en preview. No cierre oficial.

Matriz [ACEPTACION_MONTAJE_ERP.md](../ACEPTACION_MONTAJE_ERP.md): referencia CI/restauración comprobada, recorrido por rol, decisiones, interruptores, promoción y contingencia. La aceptación real y configuración siguen pendientes.
