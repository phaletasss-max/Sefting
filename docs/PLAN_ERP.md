# Plan del ERP Sefting · avance y fases pendientes

Fecha: 2026-12-03 · Rama base: `feat/sistema-fase-2` · Detalle por función: [AUDITORIA_ERP.md](AUDITORIA_ERP.md)

## Decisiones tomadas

| Tema | Decisión |
|---|---|
| Ramas `codex/erp-integracion` (Sefting-ERP) y `codex/s2-aislamiento-preview` (Sefting-S2) | Se sigue sobre `feat/sistema-fase-2` (la que está en producción) y se porta lo útil. Los worktrees se retiraron. Sus cambios sin commitear quedaron en las ramas **locales** `respaldo/erp-integracion-wip` y `respaldo/s2-aislamiento-wip`. No se subieron a GitHub porque el repositorio es público. Los datos privados de `legacy-data/` se copiaron a `legacy-data/desde-sefting-erp/` (ignorada por git). |
| Sefting Demo / Sefting RUC | Una sola base. **Demo** = todas las ventas vigentes (internas y fiscales). **RUC** = solo ventas con comprobante **aceptado por SUNAT** en ambiente de producción. Se elige con el selector del dashboard. |
| Emisión SUNAT | Mediante proveedor **PSE/OSE por API**. Se deja un adaptador genérico con modo prueba y una guía para registrar URL y token. |

## Avance estimado por módulo

El porcentaje mide cuánto de la función pedida ya existe en código probado (migración, interfaz y test). No incluye la puesta en producción.

| Módulo | Avance | Qué hay | Qué falta |
|---|---:|---|---|
| Dashboard / vista general | 90 % | Ventas y compras del año, últimos 12 meses con diferencia, caja del día, enviados a SUNAT, más vendidos, catálogo, CxP, régimen tributario, selector Demo/RUC | Elegir otro año; exportar |
| Catálogo (productos y servicios) | 80 % | Alta, edición, activo/inactivo, SKU y código de barras únicos, auditoría | Imágenes, stock inicial al crear, stock mínimo, precios por mayor |
| Vehículos de entrada (taller) | 85 % | Visitas, órdenes de trabajo, actas, sugerencias de vehículo | Fotos y firmas de actas en Storage |
| Mantenimientos | 75 % | Programación desde la ficha, resolución | Recordatorios fuera del panel, historial importado |
| Cotizaciones | 55 % | Registro desde la visita, conversión a venta, listado | Editar, anular, PDF de cotización, cotizaciones de mostrador |
| Ventas (comercial) | 65 % | Venta de taller y mostrador, cobros, anulación y devolución de mostrador | Editar venta, anular venta de taller, ventas suspendidas, promociones |
| Compras (comercial) | 70 % | Proveedores, órdenes, recepción, pagos, CxP | Editar/anular orden, devolución a proveedor, CxP manual |
| Caja | 75 % | Turnos, movimientos, pagos a proveedores, efectivo esperado | Reabrir turno, cuentas bancarias |
| Inventario | 60 % | Stock por almacén, kardex, ajustes | Transferencias, conteo físico, valorización (en rama de respaldo) |
| Clientes | 40 % | Directorio y alta desde el vehículo | Edición directa, historial de compras |
| PDF de documentos (factura, boleta, nota interna) | 75 % | Nota de venta interna, boleta y factura en A4 y ticket de 80 mm desde cada venta, con logo, IGV conciliado y total en letras. Boleta/factura se imprimen como borrador hasta que el proveedor devuelva el PDF válido | Hash y QR del proveedor (fase C), PDF de cotización y de compra |
| Integración SUNAT (PSE/OSE) | 75 % | Adaptador JSON estilo Nubefact y modo simulado; reservar serie y número, enviar, consultar y guardar respuesta (mensaje, hash, PDF/XML/CDR) solo desde el servidor; guía en Facturación → Conexión SUNAT | Homologar con el proveedor elegido, notas de crédito y comunicación de baja, descarga de XML/CDR al almacenamiento propio |
| Vista Demo / RUC | 45 % | Dashboard | Filtro en listados de ventas, reportes y exportaciones |
| Configuración (empresa, sedes, almacenes, series) | 15 % | Régimen tributario | Pantallas de empresa, sedes, almacenes y series |
| Permisos finos | 50 % | 4 roles, MFA de administración, auditoría | Permisos por acción (anular, aprobar) |
| Crédito y cobranza | 0 % | — | Venta a crédito, cuotas, cobro, promesas |

**Avance global estimado: ~67 %** (promedio ponderado por el uso diario: ventas, catálogo, taller, PDF y SUNAT pesan el doble).

## Bloqueante de producción

Producción ejecuta el código nuevo, pero la base de Supabase no tiene las **18 migraciones** `20261203000100` a `20261203001800`. Mientras no se apliquen en orden, ventas, caja, compras, devoluciones, catálogo y dashboard pueden fallar. La pantalla **Diagnóstico** indica qué módulos faltan.

## Fases siguientes

| Fase | Contenido | Resultado esperado |
|---|---|---|
| A | Aplicar migraciones en producción y fijar `feat/sitio-publico` como rama de producción en Vercel | Lo publicado funciona sin promover a mano |
| B | ✅ **PDF de ventas** portado desde `respaldo/erp-integracion-wip` y enlazado desde cada venta | Hecho |
| C | ✅ **Adaptador SUNAT PSE/OSE** con modo simulado, envío, consulta y guía de conexión | Hecho; falta homologar con el proveedor contratado y notas de crédito |
| D | **Edición y administración de registros**: editar/anular venta de taller, cotizaciones, órdenes de compra, clientes; notas de crédito para ventas con CPE | Ningún registro guardado queda sin forma de corregirse |
| E | **Vista Demo/RUC en listados y reportes**, exportación a Excel/CSV | Ventas totales vs. facturadas en todo el sistema |
| F | Inventario: transferencias, conteo físico y valorización (portar de la rama de respaldo) | Paridad con el ERP anterior |
| G | Configuración (empresa, sedes, almacenes, series) y permisos por acción | Sin cambios por SQL |
| H | Crédito y cobranza (si el negocio lo usa) | Venta a crédito con cuotas |
