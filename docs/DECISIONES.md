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

## Panel administrativo

- El acceso usa Supabase Auth a través del servidor y cookies httpOnly. RLS exige cambio de contraseña y nivel AAL2 a administradores. El script de alta recibe la identidad por variables locales y solo muestra la contraseña temporal en una terminal interactiva.
- La primera fase limita la búsqueda a productos. La búsqueda por placa, propietario y documento depende de las tablas transaccionales del taller.
- El esquema mantiene el acceso público al catálogo. Los roles internos no reciben acceso a costos ni a las tablas privadas del catálogo por sus credenciales de sesión.

- El tramo inicial del taller separa la cotización comercial de las instrucciones de la orden de trabajo. Las descargas PDF consultan la sesión y usan el mismo RLS que las pantallas. Se eligió pdf-lib para generar estos documentos en el servidor.
- La garantía del tramo actual se calcula desde la entrega en hora de Lima. El correlativo definitivo se habilitará tras conciliar con el ERP anterior. Los PDFs de esta fase muestran una referencia interna.

## Alcance operativo actualizado

Sefting presta servicios automotrices. El sistema anterior (Apps Script) es solo una referencia de lo que usaba el taller; el ERP se diseña para el taller (ver «Alcance desde el 2026-12-04»). El sitio público presenta los servicios y permite solicitar citas. Los repuestos e insumos se consultan desde el panel autenticado. El acceso anónimo a la vista de inventario se revoca mediante la siguiente migración aprobada.

El menú interno conserva los flujos de taller, órdenes y cotizaciones de servicio. Los módulos históricos de venta de productos se registran para conciliación. El POS de mostrador y el catálogo comercial quedan fuera del alcance vigente.

## Alcance desde el 2026-12-04

- **El ERP se construye para el taller, no se migra.** El Apps Script anterior («ERP 360») era el sistema que Sefting usaba en Huancayo. Sirve solo como referencia de las funciones que usaba el negocio y como fuente de datos para importar ([REFERENCIA_SISTEMA_ANTERIOR.md](REFERENCIA_SISTEMA_ANTERIOR.md)). Lo que el ERP debe tener lo define [ESTANDAR_ERP.md](ESTANDAR_ERP.md), y el trabajo, los planes de [pt/](pt/README.md).
- Esta decisión reemplaza el párrafo anterior: la venta de mostrador, el catálogo comercial, las compras, la caja y el inventario están dentro del alcance.
- Prioridad: el núcleo del ERP del taller (cotización, caja, bancos, ventas, compras, régimen tributario y actas de ingreso y salida).
- Se descartan las metas de «paridad» con el sistema anterior: lo que no sirve a un taller no se hace, y lo que se puede hacer mejor se hace mejor.


## Decisiones del responsable (2026-12-08)

- **Costo del kardex sin IGV.** Las entradas se valorizan sin IGV, porque el IGV de las compras es crédito fiscal y va a su propia cuenta. Lo usan el costo de ventas, la utilidad y los formatos 12.1 y 13.1 (PT-07.3). Cierra las consultas 03-3, 05-4 y 09-1.
- **Descuento de un vendedor sin autorización: 0 %.** Todo descuento de un vendedor lo autoriza el administrador. El administrador no tiene tope. Se mantienen `perfiles.max_descuento = 0` para vendedores y el tope general sin límite propio.
- **Facturación electrónica por la vía gratuita.** No se contrata un proveedor (OSE/PSE) de pago. La opción prevista es el SEE desde los sistemas del contribuyente, es decir, el ERP envía directo a SUNAT, firmado con el certificado digital tributario (CDT) que SUNAT entrega sin costo a quien cumple sus requisitos. «Verificar con SUNAT»: los requisitos vigentes del CDT, incluido un tope de ingresos que mencionan fuentes no oficiales, y el procedimiento de alta del SEE del contribuyente. Hasta entonces la emisión sigue en modo simulado.
- **Producción en Vercel desde `main`.** Al publicar, `main` se crea desde la rama integrada y queda como rama de producción de Vercel, protegida con revisión (PT-18.1). Desde ese momento, `feat/sistema-fase-2` deja de publicar.
