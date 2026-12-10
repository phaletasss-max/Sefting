# Operación: respaldo, restauración y monitoreo

Volver al [índice del manual](README.md). Para el responsable del proyecto (requiere sus accesos a Supabase y Vercel; ninguna clave va en el repositorio).

## Respaldo y restauración de prueba (PT-18.2)

### 1. Confirmar el respaldo de Supabase

1. Supabase → proyecto de producción → **Database** → **Backups**.
2. Anota el plan y lo que muestra: respaldos diarios (planes pagados) y, si está activo, *Point in Time Recovery*.
3. Si el plan **no** tiene respaldos diarios, usa el respaldo propio del paso 2.

### 2. Respaldo propio con `pg_dump` (opcional o si el plan no lo incluye)

En una computadora de confianza con PostgreSQL **17** o superior instalado (el servidor de producción es 17.x y un `pg_dump` más antiguo se niega a respaldarlo):

```bash
# La cadena de conexión está en Supabase → Connect → Session pooler. No la guardes en archivos del repo.
pg_dump "$SUPABASE_DB_URL" --format=custom --no-owner --no-privileges \
  --schema=public --schema=privado --schema=auth \
  --schema=storage --schema=supabase_migrations \
  --file "sefting-$(date +%Y%m%d).dump"
# Cifrar antes de guardarlo fuera de la computadora:
gpg --symmetric --cipher-algo AES256 "sefting-$(date +%Y%m%d).dump"
```

Antes de cifrar, comprueba que el archivo abre: `pg_restore --list "sefting-$(date +%Y%m%d).dump" | head` debe listar tablas de `public`, `privado`, `storage` y `supabase_migrations`.

Guarda el `.gpg` en un lugar distinto de Supabase (disco externo o nube privada) y la frase de cifrado en el gestor de contraseñas. Borra el `.dump` sin cifrar.

### 3. Restauración de prueba (hacerla al menos una vez por trimestre)

1. Crea un proyecto Supabase **aparte** (nunca sobre producción).
2. Opción A (respaldo de Supabase): **Backups** → *Restore to new project*, si el plan lo ofrece.
3. Opción B (`pg_dump`): descifra y restaura en el proyecto de prueba:
   ```bash
   gpg --decrypt sefting-AAAAMMDD.dump.gpg > sefting.dump
   pg_restore --dbname "$PRUEBA_DB_URL" --no-owner --no-privileges --clean --if-exists sefting.dump
   ```
4. Verifica: en el SQL Editor del proyecto de prueba ejecuta `supabase/diagnostico-migraciones.sql` (todas las filas en `true`) y compara conteos con producción:
   ```sql
   select (select count(*) from public.clientes) clientes,
          (select count(*) from public.ventas_taller) ventas,
          (select count(*) from public.auditoria) auditoria;
   ```
5. Anota el resultado en la tabla de abajo y elimina el proyecto de prueba (contiene datos reales).

| Fecha | Origen (Supabase / pg_dump) | Diagnóstico OK | Conteos iguales | Responsable |
|---|---|---|---|---|
| — | — | — | — | — |

## Monitoreo de errores (PT-18.4)

`src/instrumentation.ts` registra cada error no controlado del servidor (páginas, rutas y server actions) como una línea `[sefting-error] {...}` en la salida de errores, sin mensaje de excepción, digest, cuerpos, cookies ni path real de la solicitud. Vercel guarda esas líneas en sus registros. Falta activar la alerta (requiere la cuenta del responsable):

1. Vercel → proyecto → **Observability** (o **Logs**): confirma que se ven los registros de las funciones.
2. Filtra por el texto `[sefting-error]` y configura una alerta por correo para esas líneas (Vercel → **Settings** → **Notifications** / *Alerts*, según el plan). Si el plan no lo incluye, conecta un servicio externo (por ejemplo Sentry) con su variable de entorno solo en Vercel, nunca en el repositorio.
3. Prueba: en un *preview*, provoca un error (por ejemplo, abre una ruta de exportación con la base desconectada) y confirma que llega la alerta. Anota la fecha:

| Fecha | Entorno | Alerta recibida | Responsable |
|---|---|---|---|
| — | — | — | — |

### Alternativa de aviso mediante webhook (candidato)

En preview, configura `SEFTING_ALERTAS_ERRORES=1` y `SEFTING_ALERTAS_URL` con el endpoint HTTPS de un receptor de alertas confiable que acepte JSON (no una URL de dominio privado, no redirecciones). El receptor debe estar bajo control del responsable, con DNS confiable; no registrar su URL secreta. El cuerpo solo tiene `evento`, `entorno`, `nivel`. Un 2xx confirma recepción HTTP, no entrega de correo. Provoca un error controlado en preview y confirma recepción y notificación final. La frecuencia se limita por instancia, no globalmente. Si falla, se registra un aviso genérico; deshabilita tras prueba si no se autoriza producción.

## CI (PT-18.3)

`.github/workflows/ci.yml` corre `npm test`, `npm run typecheck`, `npm run lint` y `npm run build` en cada push y pull request, sin secretos. Para exigirlo antes de unir cambios: GitHub → **Settings** → **Branches** → regla de la rama de producción → *Require status checks* → «Test, tipos, lint y build».

## Ensayo automatizado sintético (PT-18.2)

Ejecuta `bash scripts/restauracion-ensayo.sh` desde el repositorio con Docker, o el workflow «Ensayo de restauración PostgreSQL». No utiliza cadenas de conexión reales. El contenedor PostgreSQL 17 sin red se elimina al finalizar y el dump temporal nunca se publica. Compara diagnóstico y huellas de datos ficticios; verifica ACL de cola fiscal y RLS y privacidad del bucket. No sustituye restaurar un respaldo real en un proyecto Supabase separado. Los bytes de objetos Storage no forman parte de pg_dump: se requiere respaldo independiente y prueba de recuperación de archivos. En la restauración real revisar también roles, grants y políticas; si se usa `--no-privileges`, reponer permisos explícitamente antes de abrir el sistema.
