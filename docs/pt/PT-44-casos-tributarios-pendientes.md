# PT-44 · Casos tributarios pendientes

| | |
|---|---|
| Estado | ⬜ pendiente |
| Prioridad | Alta en 44.1; el resto espera al contador |
| Zona | Zona 4 · Caja y facturación |
| Partes | 4 |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

Creado en la auditoría del 2026-12-24. No hay nada programado. Los nombres de tablas y funciones nuevas son una propuesta: compruébalos contra el código antes de empezar.

## Qué se encontró

- El sistema avisa que una factura puede llevar detracción (`src/lib/sistema/cpe/reglas.ts`), pero no registra el depósito ni separa lo que paga el cliente de lo que va a la cuenta de detracciones. PT-14 solo cubre informarla al proveedor.
- El adelanto no emite comprobante de anticipo, y el comprobante electrónico no admite dólares. `cuentas_bancarias.moneda` solo acepta soles.
- La guía de transferencia es un documento interno: el propio PDF aclara que no es guía de remisión SUNAT.

## Partes

### PT-44.1 ⬜ Detracción en el cobro

- **Qué hace:** Registrar en una factura sujeta a detracción cuánto se cobra y cuánto se deposita en la cuenta de detracciones.
- **Base:** `detracciones_venta_erp` (tasa, importe, constancia, fecha) y tipo de cuenta bancaria «detracciones». Tasa y monto mínimo van en los parámetros tributarios confirmados, no en el código.
- **Interfaz:** En la venta, los dos importes y «Registrar constancia». En Cuentas por cobrar, las constancias que faltan.
- **Reglas:** La venta queda pagada cuando están el cobro y la constancia. El dinero de esa cuenta no se suma al disponible para gastos.
- **Test:** Redondeo, constancia repetida, anulación, y contabilidad y banco cuadrados.
- **Depende de:** PT-10.3, PT-32
- **Hecho cuando:** una factura con detracción queda en cero con el cobro y su constancia, y el contador aprueba el asiento.

### PT-44.2 ⏸ Comprobante de anticipo

- **Qué hace:** Emitir el comprobante del adelanto y descontarlo en la factura final.
- **Base:** Vínculo entre adelanto, comprobante de anticipo y venta.
- **Interfaz:** «Emitir comprobante» en el adelanto.
- **Reglas:** El ingreso no se declara dos veces.
- **Test:** Un anticipo, varios anticipos y anulación.
- **Depende de:** PT-14.1, PT-28.1 y confirmación del contador
- **Hecho cuando:** la factura final descuenta el anticipo y el registro de ventas no lo duplica.

### PT-44.3 ⏸ Comprobantes y cuentas en dólares

- **Qué hace:** Emitir en dólares y llevar una cuenta bancaria en esa moneda.
- **Base:** Moneda y tipo de cambio en el comprobante; cuentas en USD con su equivalente en soles.
- **Interfaz:** Moneda visible en la venta, el PDF y Bancos.
- **Reglas:** El tipo de cambio queda guardado en el comprobante. Una cuenta no mezcla monedas.
- **Test:** Diferencia de cambio y conciliación.
- **Depende de:** PT-14.1, PT-28.3 y criterio del contador
- **Hecho cuando:** una factura en dólares concilia con su cuenta y su registro en soles.

### PT-44.4 ⏸ Guía de remisión electrónica

- **Qué hace:** Emitir la guía cuando se trasladan repuestos por la vía pública.
- **Base:** Por definir con el proveedor de facturación.
- **Interfaz:** Desde la transferencia o la venta.
- **Reglas:** La guía interna actual se mantiene y sigue diciendo que no tiene valor ante SUNAT.
- **Test:** Datos del traslado y del conductor completos.
- **Depende de:** PT-05, PT-14.1 y confirmación del contador
- **Hecho cuando:** una guía queda aceptada en el ambiente de pruebas.

## Por decidir

El contador confirma la tasa y el mínimo de detracción, si se emiten anticipos, el tipo de cambio y si los traslados del taller necesitan guía.

## Al terminar este PT

Cuando todas sus partes estén ✅, renombra el archivo con `-listo.md` mediante `git mv`, cambia su estado y actualiza la tabla de [README.md](README.md).
