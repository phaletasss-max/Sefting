# Fases grandes de montaje de Sefting ERP

Cambio de metodología solicitado el 07/12/2026: entregar bloques completos de negocio, no una parte aislada por sesión. La rama candidata única es `feat/erp-montaje-integrado`. Conservar las 108 partes del índice como criterios trazables; no convertir automáticamente un candidato en parte cerrada.

| Fase | Alcance integrado | Criterios de entrega |
| --- | --- | --- |
| A. Comercial-financiera | PT-03, 07, 08, 09, 10, 13, 15, 28, 29, 32 | Venta/cotización, compras, recepción, devoluciones, saldos, costos, reportes y controles de descuento; prueba desde origen hasta cierre y permisos |
| B. Taller y ejecución | PT-04, 06, 16, 17, 20, 21, 22, 23, 24.1, 27, 30, 31 | OT, repuestos, reservas, consumos, adicionales autorizados, actas, calidad, mantenimiento y UX móvil; sin doble consumo ni venta fuera de alcance |
| C. Cliente y comunicación | PT-24.2, 25, 26 | Tokens seguros, consentimiento, portal, aprobación, historial y mensajería; pruebas de acceso cruzado, expiración y revocación |
| D. Facturación y montaje | PT-11, 12, 14, 18, 01, 02, 05, 19 (si autorizado) | Configuración, permisos, diagnóstico, copias/restauración, observabilidad, homologación fiscal y guion de montaje; sin credenciales en Git |

## Reglas de entrega
- Cada fase se implementa conjuntamente con sus dependencias y pruebas de extremo a extremo. Se permite dividir en commits por cohesión técnica, no por obligación de una sola parte.
- CI: PGlite, rutas Next, TypeScript, lint y build. Aprobación manual de UX, permisos y reglas contables por el responsable.
- Las partes bloqueadas por decisión del negocio o proveedor permanecen identificadas: no simular homologación, pagos reales o aceptación SUNAT.
- SQL nuevo con versión creciente, diagnóstico y paquete reproducible. No aplicar a Supabase ni desplegar Vercel desde esta tarea.

## Fase A: corte de entrega actual
- Devolución parcial de mostrador directo PEN: propuesta, autorización admin, ejecución idempotente, reposición original, caja, CxC, reportes, cobros posteriores y margen.
- Control de ejecución deshabilitado por defecto; solo probar su activación en una base aislada y con aprobación del responsable. No activar en producción por defecto.
- Exportación de ventas distingue importe original, ajuste y neto; documentos originales no cambian.
- NC parcial: payload offline experimental, sin envío ni correlativo fiscal. Requiere proveedor y homologación.
- Pendiente: devoluciones sucesivas, taller, reembolsos no efectivo, adelantos/USD, enlace fiscal, cierre de compras y descuentos. No declarar Fase A cerrada.
