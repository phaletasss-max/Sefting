# Avance

## Fase 0. Base del proyecto

Se inicializó Git, se excluyeron los insumos privados del ERP y se configuraron Next.js, TypeScript, Tailwind, ESLint y Prettier. El remoto público todavía no tenía una rama base. El dominio de Vercel devolvió 404 y el conector requiere autorización para inspeccionar el proyecto.

## Fase 1. Sitio público

Se entregaron los dos heroes, las seis páginas de servicio, el catálogo con filtros y paginación, el formulario de cita con derivación a WhatsApp, el guardado opcional con Supabase y las rutas de SEO y privacidad. El catálogo está vacío hasta aprobar el export público. Los datos y medios faltantes se detallan en PENDIENTES.md.

### Verificación local

- npm run typecheck, npm run lint y npm run build.
- Navegación y formulario en Chromium a 390 px y 1440 px, con destino de WhatsApp interceptado para verificar el mensaje con datos ficticios.
- Búsqueda con tildes, filtros combinados, paginación y cotización con productos ficticios. También se probó la exclusión de columnas privadas en el exportador.
- Migración de citas en PostgreSQL embebido con roles equivalentes a Supabase. Se verificó el permiso de inserción del servicio y la denegación de lectura anónima.
- Lighthouse móvil en la portada local. Rendimiento 100, accesibilidad 100, buenas prácticas 96 y SEO 100.
- El modelo integral, el importador ERP y la ficha interna corresponden a la fase 2.

## Catálogo público y datos de contacto

Se incorporaron los datos de Config, el logo optimizado, el favicon, Open Graph y el enlace Cómo llegar. Los enlaces del sitio y las citas usan el número peruano normalizado.

El cruce con Stock dejó 526 repuestos publicables de 631 filas. Se excluyeron 91 servicios, 3 combos, 10 almacenables sin existencia física positiva y una fila con existencia y sin nombre. Las incidencias están en CATALOGO-REPORTE.md y los servicios en SERVICIOS-DETECTADOS.md.

Para regenerar, coloca Productos.html y Stock.html en legacy-data/ y ejecuta npm run catalogo:export. npm test comprueba las claves permitidas del JSON. También pasaron typecheck, lint y build.

Se verificaron los filtros combinados, la búsqueda con tildes, la página final del catálogo y los enlaces de WhatsApp en Chromium a 390 px y 1440 px. Lighthouse móvil en /repuestos obtuvo rendimiento 99, accesibilidad 100, buenas prácticas 100 y SEO 100.
