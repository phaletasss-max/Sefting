# Supabase de Sefting

Con el alcance actualizado, la landing solo consulta la ficha pública de la empresa. El inventario se consulta desde el panel autenticado. La migración inventario_interno revoca el permiso público de la vista que usaba el catálogo anterior. Las referencias a ese catálogo en el historial corresponden a la versión previa.

Usa un proyecto dedicado a Sefting. Configura proyectos y claves separados para la vista previa y producción cuando ambos entornos deban conectarse a una base. El sitio usa el JSON y la ficha local cuando falta configuración o falla una lectura. Una vista de catálogo vacía cuenta como una respuesta válida.

## Preparación

1. Crea el proyecto de Sefting en Supabase. Aplica las migraciones de `supabase/migrations` por orden, incluida la primera de citas, mediante Supabase CLI o el editor SQL.
2. Configura en Vercel `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY` para el entorno correspondiente. La clave pública puede ser la clave publicable o la anónima heredada. Vuelve a desplegar para incorporar los valores.
3. Configura `SUPABASE_SERVICE_ROLE_KEY` únicamente en el entorno del importador o del servidor que guarde citas. Déjala sin configurar en Vercel si solo se necesita el catálogo. Usa la clave heredada service_role o la clave secreta del proyecto, según corresponda.
4. Extrae Config.html, Productos.html y Stock.html a `legacy-data/`. Ejecuta `npm run import:legacy`. La simulación no se conecta a Supabase. Revisa el reporte local.
5. Pon la URL y la clave de servicio en `.env.local` o en el entorno del proceso e inicia la carga con `npm run import:legacy -- --apply`. Esta operación actualiza por identificador de origen en una transacción. Para cada producto incluido trata Stock como una instantánea completa y elimina las filas de ese producto ausentes del export. Conserva productos ajenos al lote. Repite el mismo lote si una desconexión impide confirmar el resultado.

La opción `--allow-orphan-stock` junto con `--apply` permite omitir existencias que no enlazan con Productos. Revisa el informe antes de utilizarla. La carga sigue bloqueada por cualquier otro rechazo. El export disponible contiene 20 filas de Stock sin producto asociado.

## Permisos y caché

El servidor consulta exclusivamente las vistas `catalogo_publico` y `empresa_publica` con el rol anónimo. Las tablas base tienen RLS y permisos públicos revocados. Las vistas de solo lectura tienen proyecciones fijas y usan los permisos de su propietario para acceder a esas tablas. Las cotizaciones no publican precios, costos, referencias internas ni cantidades de inventario. La ruta de citas puede insertar desde el servidor. El RPC de importación solo acepta la clave de servicio.

Las lecturas correctas se revalidan cada hora. La alternativa local se usa si no hay datos de empresa válidos, si la conexión falla o si falta configuración. Para verificar permisos y filtros en una base PostgreSQL embebida ejecuta `npm test`. El test aplica las migraciones, simula una carga repetida y verifica las vistas con los roles de Supabase.

## Rotación

Crea una clave de reemplazo en el proyecto, cámbiala en el importador y en los entornos de Vercel que la usan, vuelve a desplegar y verifica las dos vistas y el guardado de citas si está activo. Revoca la clave anterior cuando el reemplazo funcione. Evita rotar el secreto JWT heredado sin revisar primero otros clientes que lo utilicen. [Claves de API de Supabase](https://supabase.com/docs/guides/api/api-keys)

### Aplicar las migraciones con la CLI

Si prefieres la CLI en lugar del editor SQL, autentícala con `npx supabase login`. Ejecuta `npx supabase init` si aún no existe `supabase/config.toml`. Vincula solo el proyecto nuevo de Sefting con `npx supabase link --project-ref TU_PROJECT_REF`. Revisa `npx supabase db push --dry-run` antes de ejecutar `npx supabase db push`. [Referencia de la CLI](https://supabase.com/docs/reference/cli/v1/supabase-init)

## Estado del proyecto Sefting

El proyecto `gbbresklybitqiirzrdn` ya tiene aplicadas las migraciones de citas y catálogo por MCP. Los nombres de archivo locales coinciden con las versiones registradas en Supabase. Se verificó el acceso a ambas vistas con la clave publicable y la denegación de acceso a las tablas base. La importación del catálogo y la configuración en Vercel quedan pendientes.
