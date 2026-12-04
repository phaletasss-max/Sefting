# Zona 6 · Administración y plataforma

Módulos: configuración, permisos, reportes y exportaciones, y operación del sistema.

Código actual de la zona:

- Base: `20261202040628_0_sistema_acceso.sql` (`perfiles`, roles, `auditoria`, `sedes`), `empresa` (en `20261201005120_catalogo_empresa.sql`), `20261203001300_diagnostico_erp.sql`, `20261203001600_dashboard_erp.sql`, `20261203002100_dashboard_anio.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/seguridad/`, `diagnostico/`, `dashboard/` (con `exportar/`), `reportes/`.
- Lógica: `src/lib/sistema/auth.ts` (`requireAccess`), `menu.ts`, `xlsx.ts`, `dashboard.ts`, `regimenes.ts`.
- Tests: `scripts/sistema-acceso.test.ts`, `diagnostico-erp.test.ts`, `dashboard-erp.test.ts`, `dashboard-anio.test.ts`.

---

## PT-11 · Configuración

### PT-11.1 ⬜ Datos de la empresa y logo

- **Base:** edición de `empresa` (razón social, nombre comercial, RUC, dirección, teléfonos, cuenta bancaria para cotizaciones) solo por admin; logo en Storage.
- **Interfaz:** `configuracion/empresa`; todos los PDF toman el logo y los datos de aquí (`documentos-venta/logo.ts`, `actas-pdf.ts`).
- **Test:** un vendedor no puede editar la empresa.
- **Depende de:** —
- **Hecho cuando:** cambiar el logo se refleja en todos los PDF sin tocar código.

### PT-11.2 ⬜ Sedes, almacenes y bahías

- **Interfaz:** pantallas de sedes, almacenes (de PT-02.2) y bahías (de PT-21.3).
- **Depende de:** PT-02.2, PT-21.3
- **Hecho cuando:** se crean sin SQL.

### PT-11.3 ⬜ Series y parámetros

- **Base:** series de comprobantes (`series_cpe_erp`), IGV, vigencia de cotizaciones, tope de descuento, método de costeo (fijo una vez elegido) y formas de pago activas.
- **Depende de:** PT-11.1
- **Hecho cuando:** se cambia la vigencia por defecto y las cotizaciones nuevas la usan.

### PT-11.4 ⬜ Catálogos editables

- **Interfaz:** catálogo de servicios con precio y tiempo estándar; plantillas de checklist (revisión de las actas, control de calidad); categorías de productos.
- **Depende de:** PT-11.1
- **Hecho cuando:** agregar un punto a la revisión del acta no requiere programar.

---

## PT-12 · Permisos por acción

### PT-12.1 ⬜ Matriz rol × acción

- **Base:** `permisos (rol, accion)` con acciones como `venta.anular`, `stock.ajustar`, `caja.reabrir`, `cotizacion.aprobar`, `entrega.autorizar`, `descuento.autorizar`; función `privado.puede(accion)` que reemplaza los `rol in (...)` en las funciones nuevas y, de a poco, en las existentes.
- **Test:** cada acción con un rol con y sin permiso.
- **Depende de:** —
- **Hecho cuando:** las funciones nuevas usan `privado.puede`.

### PT-12.2 ⬜ Pantalla de permisos

- **Interfaz:** en `seguridad/`, tabla editable de roles por acciones (solo admin); cada cambio queda en auditoría.
- **Depende de:** PT-12.1
- **Hecho cuando:** quitar un permiso a un rol se refleja de inmediato.

### PT-12.3 ⬜ Intentos denegados en auditoría

- **Base:** registrar en `auditoria` los intentos rechazados de acciones sensibles (anular, ajustar, reabrir, autorizar).
- **Depende de:** PT-12.1
- **Hecho cuando:** un intento de anulación sin permiso aparece en la auditoría.

---

## PT-13 · Demo/RUC y Excel en todo el sistema

### PT-13.1 ⬜ Filtro Demo/RUC en listados

- **Base:** el mismo criterio del dashboard (RUC = comprobante aceptado por SUNAT en producción) en ventas, reportes y CxC.
- **Depende de:** —
- **Hecho cuando:** el listado de ventas filtra Demo y RUC.

### PT-13.2 ⬜ Exportar a Excel en cada listado

- **Interfaz:** botón «Exportar a Excel» con los filtros activos en ventas, compras, CxP, CxC, inventario, kardex, cotizaciones, clientes y caja (usar `src/lib/sistema/xlsx.ts` y una ruta `exportar/route.ts` por módulo, como `dashboard/exportar`).
- **Depende de:** —
- **Hecho cuando:** cada listado exporta lo que muestra.

### PT-13.3 ⬜ Reportes del pedido

- **Interfaz:** ventas por servicio, por mecánico y por cliente; rotación de inventario; productos más vendidos; stock crítico; cuentas por cobrar y por pagar; todo con Excel y PDF.
- **Depende de:** PT-07.2, PT-22.3, PT-28.2
- **Hecho cuando:** la gerencia obtiene cada reporte del pedido sin pedir ayuda.

---

## PT-18 · Operación

### PT-18.1 ⬜ Rama de producción fija

- **Tarea:** en Vercel, fijar la rama de producción (hoy se promueve a mano con 2FA) y proteger la rama en GitHub con revisión obligatoria.
- **Depende de:** decisión del responsable del proyecto ⏸
- **Hecho cuando:** un merge a la rama de producción publica solo.

### PT-18.2 ⬜ Respaldo verificado

- **Tarea:** confirmar el respaldo diario del plan de Supabase (o programar un `pg_dump` cifrado fuera de Supabase) y hacer una restauración de prueba en un proyecto aparte.
- **Depende de:** —
- **Hecho cuando:** existe una restauración de prueba documentada con fecha.

### PT-18.3 ⬜ CI en GitHub

- **Tarea:** GitHub Actions que corre `npm test`, `npm run typecheck`, `npm run lint` y `npm run build` en cada push y pull request.
- **Depende de:** —
- **Hecho cuando:** un pull request muestra los cuatro chequeos en verde.

### PT-18.4 ⬜ Monitoreo de errores

- **Tarea:** registro de errores del servidor (Vercel Observability o un servicio externo) con alerta al responsable.
- **Depende de:** —
- **Hecho cuando:** un error forzado en un preview llega como alerta.

### PT-18.5 ⬜ Manual de usuario y datos de ejemplo

- **Tarea:** manual corto por rol (recepción, mecánico, caja, almacén, gerencia) en `docs/manual/` con capturas; script de datos de ejemplo para un Supabase de pruebas (nunca producción).
- **Depende de:** —
- **Hecho cuando:** una persona nueva registra un ingreso y una venta solo con el manual.
