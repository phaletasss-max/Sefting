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

## Portada con auto interactivo

La variante `/?v=auto` contiene seis puntos sobre una ilustración SVG original, un recorrido con scroll nativo y enlaces de servicio y WhatsApp. Se conservan la portada predeterminada y las variantes a y b. `AUTO-HERO.md` explica cómo sustituir la imagen y ajustar las coordenadas.

- Chromium de escritorio con tamaños 1440 × 900, 1280 × 720, 1920 × 1080, 768 × 1024, 390 × 844 y 360 × 640. Se verificaron los seis botones, la recarga en un tramo, el enlace para saltar, el ancho y la visibilidad de las tarjetas.
- Se probó el giro a 844 × 390 y el regreso a vertical, rueda lenta y rápida en ambos sentidos, Tab, Enter, flechas, Escape, movimiento reducido y navegación sin JavaScript.
- Lighthouse móvil local en la variante auto. Rendimiento 96, accesibilidad 100, buenas prácticas 100 y SEO 100. Desplazamiento acumulado de diseño de 0. El SVG pesa aproximadamente 4 KB.
- Pasaron typecheck, lint, build y npm test. La comprobación en Safari de un iPhone físico queda pendiente.

[Ficha de la portada](AUTO-HERO.md) · [Captura de escritorio](capturas/auto-escritorio.jpg) · [Captura móvil](capturas/auto-movil.jpg)

## Pulido profesional y Supabase

Se ajustaron la jerarquía tipográfica, la cuadrícula, los controles, el encabezado y el pie. El auto usa una sombra de contacto y puntos de anillo fino que respetan la preferencia de movimiento reducido. Las fotos faltantes usan un marcador visual neutro.

La empresa y el catálogo se leen en el servidor desde las vistas de Supabase y se revalidan cada hora. La ficha local y el catálogo versionado respaldan las lecturas. Los datos internos y las citas tienen permisos restringidos.

- Pasaron typecheck, lint, build y npm test. Se probaron los seis tamaños de pantalla solicitados, la recarga, el giro, el teclado y la vista sin JavaScript.
- Lighthouse móvil local. Portada interactiva 96/100/100/100 y catálogo 97/100/100/100, en orden de rendimiento, accesibilidad, buenas prácticas y SEO.
- Se probó Next con una API local simulada para verificar las dos vistas, los enlaces de WhatsApp y el respaldo ante un fallo de red. También se aplicó el export dos veces en PostgreSQL local y se verificó que los 526 repuestos visibles coinciden con el JSON.
- La simulación contó 631 productos, 536 filas de existencias vinculadas y 20 filas sin producto asociado. La activación de un proyecto dedicado está en SUPABASE.md.

[Antes en escritorio](capturas/profesional-antes-escritorio.jpg) · [Después en escritorio](capturas/profesional-despues-escritorio.jpg) · [Antes en móvil](capturas/profesional-antes-movil.jpg) · [Después en móvil](capturas/profesional-despues-movil.jpg)

## Publicación de la portada

La portada interactiva queda como entrada principal tras la aprobación de publicación. Las variantes a y b siguen disponibles. Mientras se crea el proyecto de Supabase, la web usa el catálogo y la ficha versionados.

## Sistema fase 1

Se implementó el acceso por Supabase Auth, cambio obligatorio de contraseña, MFA para administradores, menú en el orden del sistema anterior, temas, gestión de perfiles, auditoría y búsqueda de productos. Las pantallas todavía sin flujo están rotuladas dentro del panel. Las sedes se pueden simular desde el importador.

Las pruebas automatizadas de PostgreSQL validan permisos por rol, MFA, desactivación y auditoría. Chromium verificó el acceso simulado, la protección de rutas, cookies httpOnly, cambios de tema y cierre de sesión a 1440, 1280, 1024 y 390 px. La entrega de correos y el enrolamiento real de TOTP quedan pendientes de un entorno Auth de pruebas. La migración administrativa no se ha aplicado a producción.

[Instalación del sistema](SISTEMA.md) · [Matriz de paridad](PARIDAD.md)

## Sistema fase 2 en desarrollo

El núcleo del taller registra propietarios y vehículos, genera el acta de ingreso, avanza por cotización, aprobación, orden asignada, listo y entrega, y conserva el historial por placa y la garantía de la orden. La base valida las transiciones bajo bloqueo. El mecánico solo consulta y finaliza órdenes asignadas. La orden y el PDF usan instrucciones técnicas separadas de la cotización.

Se verificó el flujo SQL con datos ficticios, las denegaciones por rol, el IGV, el registro de salida y la descarga de PDF. En Chromium se probaron tablero y ficha con una API de prueba a 1440, 1280, 1024 y 390 px. Quedan pendientes fotos y firmas, líneas de repuestos, garantía por ítem, recordatorios, envío de documentos y conciliación de correlativos. La venta, stock, kardex y caja se trabajan en la fase 3.

### Actas y mantenimiento preventivo

El menú de taller enlaza la ficha de vehículos, el tablero y un listado de actas con descarga de PDF. Desde la ficha se puede programar un mantenimiento vinculado a una visita entregada y resolverlo como atendido o anulado. El panel avisa cuando se alcanza la fecha o el kilometraje. El envío externo y la carga histórica siguen pendientes.

La landing presenta los servicios de Sefting y las citas. La ruta anterior de repuestos enlaza al servicio de cambio de piezas. El inventario queda en el panel interno y la nueva migración revoca el acceso público a su vista. El panel enlaza las cotizaciones a las visitas del taller.

## Separación de dominios

Sefting.vercel.app queda reservado al sistema administrativo. El cambio está preparado en la rama de taller, con el panel en la raíz y las rutas públicas deshabilitadas en ese modo. El sitio de servicios queda guardado para otro dominio. La producción sigue sirviendo su versión anterior hasta completar la preparación del acceso administrativo.

## QR y módulos de consulta

El acceso admite configurar TOTP por QR con descarga y conserva la clave manual como alternativa. Se habilitaron las consultas de propietarios, servicios, repuestos, existencias y visitas por estado. El menú omite los módulos que todavía carecen de flujo operativo. La prueba de inventario valida sus campos y denegación a mecánicos.

### Directorio de clientes

La versión administrativa muestra un directorio con búsqueda, resultados paginados, estados y acceso a vehículos. La acción de registro abre el formulario de taller. El inicio enlaza los módulos activos y el menú destaca la sección actual. La migración de consulta de existencias ya se aplicó en Supabase y coincide con el historial local. Los registros reales de clientes e inventario siguen pendientes de carga.

## ERP · estabilización de fase 1 (2026-12-02)

Rama `feat/erp-fase-1-catalogo-cotizaciones`. Se completaron categorías administrativas, cancelación bloqueada si la orden tiene kardex, separación de asignación e inicio, acta cerrada configurable e interpretación configurable del IGV. Se reforzaron las políticas de evidencias por mecánico asignado y el ensayo de reversión.

[CI 46931384474](https://github.com/phaletasss-max/Sefting/actions/runs/46931384474): instalación, lint, typecheck, 9 pruebas y build verdes; Supabase local limpio, migración sintética y reversión con costos y stock conservados. MFA real, costos y reimportación aprobaron. La prueba REST detectó HTTP 500 P0002 al editar una cotización aprobada; se corrigió a un rechazo explícito y se requiere repetir CI. Estado: pendiente de cierre completo, sin cambios de producción ni inicio de fase 2. Ver [validación](ERP-FASE-1-VALIDACION.md).

## ERP · validación automatizada completa de fase 1 (2026-12-02)

Rama `feat/erp-fase-1-catalogo-cotizaciones`. [CI 46932311345](https://github.com/phaletasss-max/Sefting/actions/runs/46932311345) pasó por completo y resolvió el rechazo REST de cotización aprobada. Después se añadió vencimiento por consulta y se mantuvieron las regresiones originales junto a 13 casos nominales de API real; dos controles nominales de migración/reversión y uno del contrato público completan la matriz individual.

[CI 46934424333](https://github.com/phaletasss-max/Sefting/actions/runs/46934424333) · commit de código `0f41ae042590978e44f65e98eb115dc80d8ca76d` · SUCCESS en code y api-local: npm ci, lint, typecheck, npm test (9/9), build, test:erp-api (13/13 casos nominales más regresión), migración limpia, migración sintética y reversión, contrato público y limpieza aprobados. Se acreditaron los puntos 01–13 y los controles automatizados del 14. Ver [matriz de evidencia individual](ERP-FASE-1-VALIDACION.md#estabilización-final-y-matriz-de-evidencia-individual--2026-12-02).

Vencimiento persistido al consultar, con fecha de Lima y registro histórico. Los dos modos de precio al IGV 18% y su redondeo, inactivación de producto con historial, aislamiento de dos mecánicos, stock, descuentos, estados, inmutabilidad, ocho correlativos simultáneos y doble conversión sin duplicar materiales fueron verificados mediante casos independientes. Pendientes: validación visual y confirmaciones de administradora, incluidos parámetros y conciliación del export real. No hay autorización para fusionar, iniciar fase 2 o tocar producción.

## ERP · cierre administrativo de fase 1 (2026-12-02)

[CI final 46934716414](https://github.com/phaletasss-max/Sefting/actions/runs/46934716414) · commit `a0e96cf54977398c776f1075f42f0e0154b3e4d2`: code y api-local SUCCESS, 9/9 regresiones y 13/13 casos nominales de aceptación, controles de migración/reversión y contrato público aprobados. Matriz actualizada a la última ejecución comprobada. Punto 14 permanece pendiente de confirmación explícita de revisión visual. Se documentó el redondeo por línea con numeric de PostgreSQL, mitad alejándose de cero, ambas modalidades de IGV y los requisitos de conciliación fiscal futura.

**Regla para reportes de Fase 7 (no implementados ahora):** el vencimiento se materializa por consulta autorizada mediante `actualizar_vencimientos_erp(p_visita,p_documento)` con fecha de America/Lima; no hay cron. Los futuros reportes que agreguen cotizaciones deben invocar el RPC con el alcance pertinente antes de consultar, usando una sesión autorizada, o calcular el estado efectivo al leer (borrador/enviada con vigente_hasta anterior a hoy en Lima → vencida, salvo anulación registrada; respetar estados terminales y prioridad de anulación). Para reportes de corte histórico usar fecha de corte e historial, no el estado actual como sustituto. Si solo se calcula al leer, no afirmar que se escribió historial; documentar la modalidad y mantener filtros y totales coherentes. No habilitar el RPC a mecánico/anon/service role por comodidad.

Entregables: [validación](ERP-FASE-1-VALIDACION.md), [guion manual y seed local](ERP-FASE-1-PRUEBA-MANUAL.md), [procedimiento condicionado de producción](ERP-FASE-1-PASO-A-PRODUCCION.md). No se ejecutó seed, ensayo con export real ni procedimiento de producción al redactarlos. No fusionar, no migrar ni iniciar fase 2. Decisiones de administradora y validación visual siguen pendientes.

## ERP · Fase 2 en desarrollo

Rama independiente `feat/erp-fase-2-inventario-kardex`, a partir del commit de Fase 1 validado en CI 46955608051. Punto 14 visual de Fase 1 permanece pendiente. Primer incremento: almacenes, documentos idempotentes de entrada/salida/transferencia, reversión compensatoria y kardex físico con UI administrativa. Pruebas de regresión y específicas añadidas, resultados de CI aún por confirmar. Valorización, consumo automático de órdenes y validación visual pendientes. Ver [plan de fase 2](ERP-FASE-2-PLAN.md). Sin fusión ni cambios en producción.

### ERP Fase 2 · valorización y consumo

Se añadieron promedio ponderado por saldo, costo de entrada obligatorio, valor histórico por movimiento y transferencia conservando valor; saldos desconocidos quedan sin conciliar. Consumo al inicio de orden configurable (desactivado por defecto) y devolución/cancelación explícita administrativa. UI de valorización y configuración de consumo, pruebas de concurrencia. La ejecución 46959378836 detectó dos errores SQL (FK diferida pendiente en DDL, auditoría requiere id); corregidos en la rama. CI final pendiente, no se declara cierre. Fase 3 no iniciada; producción intacta.

## ERP · inventario técnicamente aprobado

[CI 46961445861](https://github.com/phaletasss-max/Sefting/actions/runs/46961445861) SUCCESS en code y api-local, commit `1f8863224855e7fbbda5770d2c37dafb792aec2c`. 13/13 pruebas Node y 13/13 casos API de regresión, más aceptaciones reales de transferencias, consumo, valorización y conciliación. Pendientes visual, conciliación con datos reales y autorización de activación del consumo. Prioridad siguiente: facturación electrónica en rama separada; se posponen compras, caja, cuentas, reportes y migración final. No fusionar ni tocar producción.

## ERP · prioridad facturación electrónica

Por decisión del usuario, inventario y facturación electrónica son las únicas prioridades inmediatas. Fases 3, 4, 6, 7 y 8 quedan pospuestas. En rama `feat/erp-fase-5-facturacion-electronica` se añadió preparación interna de factura/boleta desde orden y cotización aprobada, receptor RUC/DNI, forma de pago y crédito simple, snapshots, idempotencia, descarte auditado, UI y pruebas API reales previstas. No se emite CPE ni se asignan series fiscales; integración externa pendiente de confirmar SEE/proveedor y condiciones tributarias. Ver [plan de facturación](ERP-FASE-5-FACTURACION.md). Sin despliegue ni credenciales reales.

### Facturación · emisión sandbox

Añadida reserva correlativa idempotente, payload de emisión y consulta de respuesta por adaptador NubeFact demo, UI admin y pruebas locales simuladas. CI anterior 46962388401 falló por sintaxis RAISE con porcentaje; corregido. Facturación real bloqueada; falta cuenta sandbox y homologación efectiva con el proveedor, además de requisitos contables y almacenamiento de archivos fiscales. No se realizó emisión externa. Sin producción ni fusión.
