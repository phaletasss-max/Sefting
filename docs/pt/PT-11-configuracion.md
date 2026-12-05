# PT-11 · Configuración

| | |
|---|---|
| Estado | ⬜ pendiente |
| Prioridad | Fase 5 · Administración y plataforma |
| Zona | Zona 6 · Administración y plataforma |
| Partes | 4 |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

Módulos: configuración, permisos, reportes y exportaciones, y operación del sistema.

Código actual de la zona:

- Base: `20261202040628_0_sistema_acceso.sql` (`perfiles`, roles, `auditoria`, `sedes`), `empresa` (en `20261201005120_catalogo_empresa.sql`), `20261203001300_diagnostico_erp.sql`, `20261203001600_dashboard_erp.sql`, `20261203002100_dashboard_anio.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/seguridad/`, `diagnostico/`, `dashboard/` (con `exportar/`), `reportes/`.
- Lógica: `src/lib/sistema/auth.ts` (`requireAccess`), `menu.ts`, `xlsx.ts`, `dashboard.ts`, `regimenes.ts`.
- Tests: `scripts/sistema-acceso.test.ts`, `diagnostico-erp.test.ts`, `dashboard-erp.test.ts`, `dashboard-anio.test.ts`.

## Partes

### PT-11.1 ✅ Datos de la empresa y logo

- **Base:** edición de `empresa` (razón social, nombre comercial, RUC, dirección, teléfonos, cuenta bancaria para cotizaciones) solo por admin; logo en Storage.
- **Interfaz:** `configuracion/empresa`; todos los PDF toman el logo y los datos de aquí (`documentos-venta/logo.ts`, `actas-pdf.ts`).
- **Test:** un vendedor no puede editar la empresa.
- **Depende de:** —
- **Hecho cuando:** cambiar el logo se refleja en todos los PDF sin tocar código.
- **Hecho:** migración `20261207050000_configuracion_empresa` (`empresa_erp`, `actualizar_empresa_erp`, `registrar_logo_empresa_erp`, `retirar_logo_empresa_erp`, tabla `empresa_logos` con historial y vista `empresa_logo_publico`); pantalla `configuracion/empresa`; `prepararLogo({}, …)` toma el logo cargado sin cambiar ninguna ruta de PDF y vuelve al archivo `public/media/logo-sefting.webp` si no hay logo o la base no responde. El logo se guarda en la base (PNG ≤ 1 MB) y no en Storage para no depender de buckets ni claves. Test: `scripts/configuracion-empresa.test.ts`.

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

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-11-configuracion-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).
