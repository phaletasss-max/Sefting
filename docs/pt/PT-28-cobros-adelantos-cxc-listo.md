# PT-28 · Cobros, adelantos y cuentas por cobrar

| | |
|---|---|
| Estado | ✅ listo |
| Prioridad | Fase 1 · Núcleo: cotización, caja, bancos, ventas, compras y régimen |
| Zona | Zona 4 · Caja y facturación |
| Partes | 3 |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

Módulos: caja, cobros, crédito y comprobantes SUNAT.

Código actual de la zona:

- Base: `20261203000700_caja_erp.sql` (turnos y movimientos), `20261203001000_caja_pagos_proveedor.sql`, `20261203000400_ventas_taller.sql` (`registrar_cobro_taller`, medios efectivo, tarjeta, transferencia y billetera), `20261203001400_cpe_ventas.sql`, `20261203001700_documentos_venta.sql`, `20261203001800_respuesta_cpe.sql`, `20261203002000_notas_credito.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/caja/`, `facturacion/`, `ventas/`.
- Lógica: `src/lib/sistema/cpe/` (adaptador PSE/OSE con modo simulado), `src/lib/sistema/documentos-venta/` (PDF A4 y ticket).
- Tests: `scripts/caja-erp.test.ts`, `cpe-pse.test.ts`, `documentos-venta.test.ts`.
- Guía SUNAT: `docs/SUNAT-ACTIVACION.md`, `docs/FACTURACION-SEFTING.md`.

## Partes

### PT-28.1 ✅ Adelantos

- **Base:** cobro a cuenta de una cotización aprobada u OT antes de la venta (para comprar repuestos); al registrar la venta se aplica como pago. Si se anula, se devuelve o queda como saldo a favor.
- **Test:** un adelanto de S/ 100 deja la venta de S/ 300 con saldo S/ 200, y la entrega (PT-20) lo respeta.
- **Depende de:** PT-03.2
- **Hecho cuando:** el adelanto aparece en la venta y en la caja del día en que se cobró.

- **Hecho:** migración `20261207080000_adelantos.sql`: tabla `adelantos_erp` (ADL-000001, cotización u OT, cliente, medio, turno de caja, liberación con motivo), vista `resumen_adelantos_erp` (aplicado, disponible, estado), `registrar_adelanto` (admin y caja; idempotente; tope = total aprobado; en efectivo exige turno abierto y registra el ingreso con `registrar_movimiento_caja`), `aplicar_adelanto` (saldo a favor a una venta del mismo cliente), `liberar_adelanto` (solo admin: devolución con retiro de caja o referencia, o saldo a favor) y `documentos_para_adelanto`. Al crear la venta de la cotización o de la visita de la OT, un trigger aplica los adelantos como cobro (`ventas_taller_cobros.adelanto_id`, sin turno para no contarlo dos veces en caja). Pantalla `ventas/adelantos` (registro, filtros, Excel y liberación), adelantos del cliente en la venta y del turno en `caja/[id]`. Test `scripts/adelantos.test.ts`.
- **Pendiente del contador:** si el adelanto debe emitir comprobante de anticipo ante SUNAT y cómo se deduce en la factura final (hoy el adelanto es un cobro interno).

### PT-28.2 ✅ Cuentas por cobrar

- **Base:** ventas con saldo pendiente forman la CxC por cliente, con antigüedad (0–30, 31–60, 61–90, más de 90 días).
- **Interfaz:** `cxc/` con filtros y Excel; en el dashboard, total por cobrar.
- **Depende de:** PT-15.2
- **Hecho cuando:** el reporte de CxC cuadra con los saldos de las ventas.

- **Hecho:** migración `20261207080200_cuentas_por_cobrar.sql`: `cuentas_por_cobrar_erp(vista, corte, buscar, tramo, límite, desde)` agrega en la base, sin límite, las ventas con saldo a una fecha de corte (cobros hasta ese día, hora de Lima), por cliente y tramo, con saldo a favor (adelantos) por cliente y filtro Demo/RUC igual que `ventas_demo_ruc_erp`. Pantalla `cxc/` (vista, corte, búsqueda, tramo, paginación) y Excel con los mismos filtros; el total cuadra con `resumen_ventas_taller` y con el «saldo total por cobrar» del dashboard (test `scripts/cxc.test.ts`).

### PT-28.3 ✅ Dólares

- **Base:** moneda en cotizaciones, ventas y cobros (PEN o USD) con tipo de cambio del día registrado; los reportes convierten a soles.
- **Depende de:** PT-03.1
- **Hecho cuando:** una venta en USD se cobra en soles con el tipo de cambio del día.

- **Hecho (versión genérica):** migración `20261207080400_dolares.sql`. Los importes del ERP siguen en soles (caja, CxC, estado de cuenta y reportes no cambian); un documento en dólares guarda además moneda, tipo de cambio, fuente y fecha.
  - `tipos_cambio_erp` (compra, venta y fuente SBS, SUNAT, BCRP o manual por día) con `registrar_tipo_cambio` (solo admin; idempotente; corrección con motivo y auditoría).
  - `definir_moneda_cotizacion` (borrador) y `definir_moneda_venta` (sin cobros ni comprobante); la venta de una cotización en dólares nace en dólares con el tipo de cambio del día de la venta y su total en dólares.
  - `registrar_cobro_moneda` (admin y caja; idempotente) cobra en soles o dólares con el tipo «venta» del día: descuenta la deuda en dólares, su valor en libros al tipo de cambio de la venta, y guarda la diferencia de cambio en el cobro; si es efectivo con turno abierto la registra como ingreso o retiro de caja con `registrar_movimiento_caja`. También cobra en dólares una venta en soles. El cobro normal se rechaza en una venta en dólares; los adelantos aplicados se convierten al tipo de la venta.
  - Vista `resumen_moneda_ventas` (cobrado y saldo en dólares, diferencia de cambio). Pantalla `ventas/moneda` (tipo de cambio del día e histórico, ventas en dólares), sección «Moneda» en la venta y en la cotización. Test `scripts/dolares.test.ts`. Se retiró el laboratorio local.
- **Pendiente del contador:** qué tipo de cambio usar (compra o venta; SBS o SUNAT) y si se carga a mano o desde una fuente; cómo contabilizar la diferencia de cambio (hoy ingreso o retiro de caja solo si es efectivo); si la caja debe llevar saldo en dólares (hoy los dólares en efectivo se registran por su valor en soles); emisión del comprobante electrónico en USD (hoy el CPE sale en soles); si la venta debe heredar el tipo de cambio de la cotización en vez del día de la venta.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-28-cobros-adelantos-cxc-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).
