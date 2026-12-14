# Guía para continuar el ERP Sefting

Esta guía es para quien siga programando el sistema, sea una persona o un asistente (Codex, ChatGPT, Claude). Léela completa antes de cambiar algo.

## Qué es

ERP interno del taller mecánico Sefting E.I.R.L. (Huancayo, Perú): taller (visitas, actas, órdenes de trabajo), cotizaciones, ventas, caja, compras, inventario, facturación electrónica SUNAT por PSE/OSE y dashboard. Interfaz y mensajes en español; moneda en soles.

- Producción: https://sefting.vercel.app (el panel vive en `/sistema`).
- **Una sola rama: `main`.** Es la única rama del repositorio y es producción: cada push a `main` se publica en https://sefting.vercel.app. No crear ramas `feat/*`, `test/*`, `codex/*` ni copias de prueba. Las ramas antiguas quedaron archivadas como tags `archivo/*` (solo lectura, no se retoman).
- **El repositorio es público.** Nada de claves, tokens, contraseñas ni datos de clientes en el código, en los commits ni en los documentos.

## Dónde está el trabajo pendiente

1. [docs/pt/README.md](docs/pt/README.md): los 32 planes de trabajo (un archivo por PT, divididos en partes que se validan solas) y el orden de trabajo. **Empieza aquí.** La prioridad es la Fase 1: cotización, caja, bancos, ventas, compras y régimen tributario.
2. [docs/ESTANDAR_ERP.md](docs/ESTANDAR_ERP.md): qué significa que un módulo esté al 100 % (definición de terminado).
3. [docs/PLAN_ERP.md](docs/PLAN_ERP.md): avance por módulo y estado de la base de producción.
4. [docs/REFERENCIA_SISTEMA_ANTERIOR.md](docs/REFERENCIA_SISTEMA_ANTERIOR.md): qué tenía el sistema anterior de Sefting (Apps Script) y dónde queda cada función en el ERP nuevo.

**Importante:** el ERP se construye según lo que necesita el taller (el estándar y los PT). **No** es una migración ni una copia del Apps Script anterior: ese sistema solo sirve de referencia de lo que usaba el negocio y como fuente de datos para importar. Si un PT y el sistema anterior difieren, manda el PT.

Toma **una parte a la vez**, en el orden de `docs/pt/README.md`, y respeta su «Depende de». Antes de programar, lee el SQL existente: `supabase/migrations/` completo es la base de datos actual (la misma que producción).

## Stack

- Next.js 16 (App Router, server actions, `useActionState`), React 19, TypeScript, Tailwind, Zod 4.
- Supabase: Postgres, Auth con TOTP obligatorio para admin, RLS. **No hay ORM**: la lógica de negocio vive en funciones SQL que la app llama con `client.rpc(...)`.
- pdf-lib para los PDF (`src/lib/sistema/actas-pdf.ts`, `src/lib/sistema/documentos-venta/pdf.ts`), sharp para imágenes.
- Tests con PGlite (Postgres embebido) que aplica todas las migraciones y simula los roles de Supabase.
- Node.js 22 o superior.

## Comandos

```bash
npm ci
npm test            # node --experimental-strip-types --test scripts/*.test.ts
npm run typecheck   # tsc --noEmit
npm run lint        # eslint .
npm run build       # next build
npx prettier --write <archivos que cambiaste>   # solo tus archivos, no todo el repo
```

Las cuatro verificaciones deben pasar antes de cada commit.

## Estructura

| Ruta | Qué hay |
|---|---|
| `supabase/migrations/` | Migraciones en orden (`AAAAMMDDhhmmss_nombre.sql`). Son la fuente de verdad de la base. |
| `supabase/aplicar-produccion-*.sql` | Paquetes de SQL para producción, generados con `scripts/sql-produccion.mjs`. Corte verificado: 161 migraciones de `main` aplicadas y 13 registros históricos adicionales de ramas archivadas; la migración `20261214190000_vistas_seguras_invocador` está preparada en `main`, pero pendiente de autorización y aplicación en Supabase. Consulta `docs/SQL_PENDIENTES.md` y el diagnóstico antes de cualquier cambio. |
| `supabase/diagnostico-migraciones.sql` | Dice qué migraciones tiene una base. Una fila por migración. |
| `scripts/*.test.ts` | Tests PGlite por módulo. `scripts/sistema-auth-fixture.ts` simula Auth. |
| `src/app/(sistema)/sistema/(panel)/` | Pantallas del panel, una carpeta por módulo, con su `actions.ts` (server actions). |
| `src/app/(sistema)/sistema/documento/` | Rutas que generan PDF. |
| `src/lib/sistema/` | Lógica compartida: `auth.ts` (`requireAccess`), `menu.ts`, `ventas.ts`, `taller.ts`, `actas.ts`, `xlsx.ts`, `cpe/` (SUNAT). |
| `src/components/sistema/` | Componentes del panel, como `Desplegable` (botón que abre un formulario). |
| `src/app/(sistema)/sistema/sistema.css` | Estilos del panel (clases `erp-*`, tema claro y oscuro). |

## Reglas de la base de datos

- Toda escritura pasa por una función `security definer set search_path = ''` en `public`, que primero verifica el rol con `privado.rol_sistema()` (admin, vendedor, mecanico, caja).
- Errores para el usuario: `raise exception '<mensaje claro en español>' using errcode = '22023'` (validación) o `'42501'` (acceso). La app muestra esos mensajes tal cual (ver `mensaje()` en `taller/visita/[id]/actions.ts`).
- Después de crear cada función: `revoke all ... from public, anon, service_role` y `grant execute ... to authenticated`. Las funciones `privado.*` no se exponen.
- Tablas nuevas: RLS activado, solo `select` por política según el rol, sin `insert`, `update` ni `delete` directos.
- **Nada se borra**: se anula con motivo o se revierte con un movimiento contrario.
- Auditoría: `create trigger auditoria_<tabla> after insert or update or delete on public.<tabla> for each row execute function privado.registrar_auditoria();` (la tabla necesita una columna `id`).
- Montos en `numeric(12,2)` y calculados en la base, nunca en el navegador.
- **Nunca edites una migración ya aplicada en producción.** Corrige con una migración nueva.
- Si una función nueva debe existir en producción, agrega su chequeo en `diagnostico_erp` o en `supabase/diagnostico-migraciones.sql`.

## Reglas de la interfaz

- Todo en español, con mensajes que dicen qué corregir.
- Validar con Zod en la server action y otra vez en la base.
- Formularios largos con `useActionState` que devuelven los valores escritos para no perderlos si hay error (ver `taller/formulario-acta.tsx`).
- `requireAccess()` al inicio de cada página y acción; `requireAccess(true)` si es solo para admin.
- Usar las clases `erp-*` existentes y `Desplegable` para abrir formularios; revisar la pantalla en tema claro y oscuro y en el ancho de un celular.

## Flujo de una migración hasta producción

1. Crear `supabase/migrations/<fecha>_<nombre>.sql` con un número mayor que la última.
2. Test en `scripts/` que cubra el caso feliz, las validaciones y los permisos.
3. Agregar la fila en `supabase/diagnostico-migraciones.sql`.
4. Generar el SQL de producción (ver el encabezado del script para los argumentos):
   `node scripts/sql-produccion.mjs <desde> <hasta>_zzz supabase/aplicar-produccion-<tema>.sql <migración previa> "<SQL: previa aplicada>" "<SQL: ya aplicada>"`
5. Probar ese SQL sobre una base PGlite con las migraciones anteriores: debe aplicarse una vez y rechazar la segunda.
6. Tras CI y restauración aprobados, el responsable del proyecto autoriza la aplicación en Supabase → SQL Editor y confirma con el diagnóstico. No aplicar DDL en producción sin autorización explícita. El código que depende de la migración solo se considera productivo después de verificar su aplicación.

## Git

- Trabajar directamente en `main`; **un commit por parte de PT**, con mensaje en español que diga qué hace y por qué (ver `git log`). Como cada push publica en producción, antes de hacer push deben pasar las cuatro verificaciones y la base de producción debe tener aplicadas las migraciones que usa el código (diagnóstico en `supabase/diagnostico-migraciones.sql`). Nunca `push --force`.
- Al terminar una parte: marcarla ✅ en su archivo `docs/pt/PT-NN-*.md`, actualizar la tabla de `docs/pt/README.md` y el porcentaje en `docs/PLAN_ERP.md`.
- Cuando un PT tiene **todas** sus partes ✅, renombrarlo con `git mv` a `PT-NN-nombre-listo.md` y poner su estado en «✅ listo».
- Nunca subir: `creds.txt`, `.env*`, `PROMPT_CODEX_*.md`, `candidate_*`, `audit_recipe.py`, `build_candidate.py`, archivos de `legacy-data/`, ni las ramas locales `respaldo/*` (contienen datos privados). Agregar archivos por nombre, no con `git add -A`.
- Cada commit a `main` activa el despliegue Git de Vercel a `sefting.vercel.app`; verificar que quede `READY` y que el SHA desplegado coincida con `main`. No crear ramas ni desplegar desde refs alternas.

## Datos

- **No crear datos de prueba en la base de producción.** Usar PGlite (tests) o un proyecto Supabase de pruebas.
- Los datos importados del sistema anterior están en `legacy-data/` (ignorada por git) y se cargan con `npm run import:legacy`.
