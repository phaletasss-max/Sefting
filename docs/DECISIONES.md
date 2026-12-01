# Decisiones

- Se inicializó Git sobre el directorio existente porque el remoto no presentó referencias. Se usó una identidad local de Codex para los commits.
- Se usó Tailwind 4 con tokens CSS y colores provisionales. Las galerías esperan el material del taller.
- El catálogo nace vacío. El exportador usa una lista de campos públicos y exige una opción explícita para escribir en el directorio que se versiona.
- El formulario deriva a WhatsApp y puede guardar la solicitud con una migración independiente. Turnstile es configurable. El límite local de intentos se aplica por instancia y se complementa con un campo trampa.
- El documento pide arrancar por las fases 0 y 1. El modelo integral del sistema queda en la fase 2.

## Datos públicos de Sefting

- Supabase de Sefting se configura como proyecto independiente por variables de entorno. La lectura del sitio usa la clave anónima en el servidor y proyecciones fijas. El RPC de importación está reservado al rol de servicio.
- Las lecturas exitosas se revalidan cada hora. El respaldo es la ficha local y el catálogo auditado del repositorio. El importador usa las mismas reglas de normalización y los mismos slugs que el exportador.
- El importador funciona en simulación por defecto. La carga explícita actualiza por identificador de origen dentro de una transacción. Las existencias huérfanas requieren autorización explícita para descartarlas en la importación. Las filas no se alteran en el ERP anterior.
