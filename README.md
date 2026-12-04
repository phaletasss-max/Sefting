# Sefting

Sitio público del taller Sefting E.I.R.L.

## Desarrollo

Requiere Node.js 22 o superior.

1. Ejecuta `npm ci`.
2. Copia `.env.example` a `.env.local` y configura los valores disponibles.
3. Ejecuta `npm run dev` y abre `http://localhost:3000`. Compara el hero con `/?v=a` y `/?v=b`.
4. Ejecuta `npm run typecheck`, `npm run lint` y `npm run build`.

## Vercel

Importa el repositorio como Next.js. Configura `main` como rama de producción cuando exista y usa los previews de Git para las ramas de trabajo. Ajusta `NEXT_PUBLIC_SITE_URL` al dominio público. El número `NEXT_PUBLIC_WHATSAPP_NUMBER` debe incluir el prefijo internacional y contener solo dígitos.

Para guardar citas, aplica la migración de `supabase/migrations` y configura `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` en el servidor. Las citas contienen datos personales. Usa un proyecto de pruebas separado en previews. Para Turnstile, configura ambas claves y registra los dominios de producción y pruebas en el proveedor.

## Catálogo

Extrae Productos.html y Stock.html del ZIP a `legacy-data/` y ejecuta `npm run catalogo:export`. El comando actualiza `src/data/catalogo.public.json`, `docs/CATALOGO-REPORTE.md` y `docs/SERVICIOS-DETECTADOS.md`. Revisa el diff y ejecuta `npm test` antes de publicar. Ajusta los nombres de categoría en `scripts/catalogo-categorias.ts`.

Las fotos autorizadas se guardan como `public/media/productos/<slug>.webp`. El catálogo muestra un ícono de la categoría mientras falte el archivo. `MOSTRAR_PRECIOS` está desactivado en `src/content/site.ts`.

## Sistema interno (ERP)

Para continuar el desarrollo del ERP, lee [AGENTS.md](AGENTS.md) y los paquetes de trabajo en [docs/pt/](docs/pt/README.md).

## Datos de Supabase

Los pasos para conectar un proyecto dedicado, validar la carga del ERP y verificar los permisos están en [Supabase de Sefting](docs/SUPABASE.md). El sitio usa la ficha y el catálogo versionados cuando falta configuración o la consulta falla.
