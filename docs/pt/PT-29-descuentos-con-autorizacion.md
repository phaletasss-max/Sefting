# PT-29 · Descuentos con autorización

| | |
|---|---|
| Estado | 🟨 en curso |
| Prioridad | Fase 5 · Administración y plataforma |
| Zona | Zona 2 · Comercial |
| Partes | 2 |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

Módulos: cotizaciones, ventas, descuentos y clientes. Estándar: [ESTANDAR_ERP.md § 2](../ESTANDAR_ERP.md#2-estándar-de-cotizaciones).

Código actual de la zona:

- Base: `cotizaciones` (en `20261202040630_0_taller.sql`: una por visita, `descripcion` y `subtotal`, IGV calculado), `20261203000400_ventas_taller.sql`, `20261203000800_ventas_mostrador.sql`, `20261203001100_devoluciones_mostrador.sql`, `20261203001900_correccion_registros.sql` (`editar_cotizacion`, anulación de ventas, `actualizar_cliente`), `20261203002000_notas_credito.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/cotizaciones/`, `ventas/` (`nueva`, `mostrador`, `[id]`, `[id]/devolucion`, `[id]/pdf`), `clientes/`, y la visita en `taller/visita/[id]/`.
- Lógica compartida: `src/lib/sistema/ventas.ts`, `src/lib/sistema/documentos-venta/`.
- Tests: `scripts/ventas-taller.test.ts`, `ventas-mostrador.test.ts`, `correccion-registros.test.ts`, `documentos-venta.test.ts`.

## Partes

### PT-29.1 🟨 Tope configurable

- **Base:** parámetro `descuento_maximo_sin_autorizacion` (por defecto 10 %). Una cotización o venta con un descuento mayor queda `pendiente de autorización`.
- **Depende de:** PT-03.2, PT-11.1
- **Hecho cuando:** un descuento de 15 % no se puede enviar ni cobrar sin autorización.

### PT-29.2 🟨 Autorizar descuentos

- **Base y pantalla:** el admin ve los descuentos pendientes y los aprueba o rechaza con motivo; queda en auditoría.
- **Depende de:** PT-29.1
- **Hecho cuando:** el descuento aprobado deja continuar la cotización o la venta.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-29-descuentos-con-autorizacion-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).

### Candidato de cotizaciones

Se usa el parámetro general existente (default 10 para nueva fila; NULL conserva ausencia de tope general) y tope individual del vendedor. Comparación por línea y agregado: precio minorista de catálogo o precio pactado si superior; líneas libres solo descuento explícito. Solicitud y decisión inmutables por revisión y huella exacta de importes/tope, permiso descuento.autorizar, guardia SQL al enviar y pantalla de detalle. Cambios invalidan la autorización; rechazo obliga nueva revisión. No altera documentos ya enviados. Pendiente validar fixtures de ventas/cotizaciones, revisar criterio de precio de catálogo con negocio, integrar ventas directas y bandeja global de pendientes. No cerrar PT.

### Bandeja administrativa

Bandeja paginada, solo admin con permiso descuento.autorizar: pendientes, obsoletas e historial, solicitante, motivo, tope y decisión. Revisión en el detalle vigente. Venta directa conserva precio de catálogo; un descuento se tramita mediante cotización y posterior conversión, no por un precio libre en mostrador. Pendiente comprobar el flujo de conversión y precio de referencia de catálogo, así como revisión autenticada y CI.

### Validación de extremo a extremo

CI 47917278092 aprobó autorización por revisión y bandeja. Refuerzo: auditoría central de solicitudes/resoluciones y bloqueos de catálogo y perfil durante el envío. Prueba nueva `descuento-auditoria-venta`: rebaja de catálogo, intento de venta directa rechazado, autorización admin, aprobación cliente, conversión idempotente, stock y cobro, y auditoría. Pendiente CI del nuevo commit y recorrido autenticado. No cambia el significado de NULL en la configuración existente; el responsable debe confirmar el tope general y criterio de precios. No se marca cierre manual.
