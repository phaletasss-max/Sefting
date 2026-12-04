# Zona 4 · Caja y facturación

Módulos: caja, cobros, crédito y comprobantes SUNAT.

Código actual de la zona:

- Base: `20261203000700_caja_erp.sql` (turnos y movimientos), `20261203001000_caja_pagos_proveedor.sql`, `20261203000400_ventas_taller.sql` (`registrar_cobro_taller`, medios efectivo, tarjeta, transferencia y billetera), `20261203001400_cpe_ventas.sql`, `20261203001700_documentos_venta.sql`, `20261203001800_respuesta_cpe.sql`, `20261203002000_notas_credito.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/caja/`, `facturacion/`, `ventas/`.
- Lógica: `src/lib/sistema/cpe/` (adaptador PSE/OSE con modo simulado), `src/lib/sistema/documentos-venta/` (PDF A4 y ticket).
- Tests: `scripts/caja-erp.test.ts`, `cpe-pse.test.ts`, `documentos-venta.test.ts`.
- Guía SUNAT: `docs/SUNAT-ACTIVACION.md`, `docs/FACTURACION-SEFTING.md`.

---

## PT-10 · Caja completa

### PT-10.1 ⬜ Arqueo por denominación

- **Base:** al cerrar el turno se registran billetes y monedas por denominación (200, 100, 50, 20, 10 soles; 5, 2, 1, 0.50, 0.20, 0.10); la base calcula lo contado y la diferencia con lo esperado. Una diferencia exige explicación.
- **Interfaz:** formulario de cierre en `caja/` y PDF del arqueo.
- **Test:** `caja-erp`: cierre con diferencia sin explicación se rechaza.
- **Depende de:** —
- **Hecho cuando:** el cierre muestra contado, esperado y diferencia.

### PT-10.2 ⬜ Reabrir turno con aprobación

- **Base:** solo admin reabre un turno cerrado del mismo día, con motivo; queda en auditoría.
- **Depende de:** —
- **Hecho cuando:** un cajero no puede reabrir y el admin sí, con motivo.

### PT-10.3 ⬜ Cuentas bancarias y depósitos

- **Base:** `cuentas_bancarias` y sus movimientos: depósitos desde caja, cobros por transferencia, Yape y Plin a la cuenta, pagos a proveedores.
- **Interfaz:** saldo por cuenta y conciliación simple por mes.
- **Depende de:** PT-10.1
- **Hecho cuando:** un depósito sale de la caja y entra a la cuenta.

### PT-10.4 ⬜ Medios de pago separados

- **Base:** distinguir `yape` y `plin` dentro de billetera (sin romper los cobros existentes, que quedan como billetera), con número de operación obligatorio.
- **Depende de:** —
- **Hecho cuando:** el cierre de caja suma Yape y Plin por separado.

---

## PT-28 · Cobros completos

### PT-28.1 ⬜ Adelantos

- **Base:** cobro a cuenta de una cotización aprobada u OT antes de la venta (para comprar repuestos); al registrar la venta se aplica como pago. Si se anula, se devuelve o queda como saldo a favor.
- **Test:** un adelanto de S/ 100 deja la venta de S/ 300 con saldo S/ 200, y la entrega (PT-20) lo respeta.
- **Depende de:** PT-03.2
- **Hecho cuando:** el adelanto aparece en la venta y en la caja del día en que se cobró.

### PT-28.2 ⬜ Cuentas por cobrar

- **Base:** ventas con saldo pendiente forman la CxC por cliente, con antigüedad (0–30, 31–60, 61–90, más de 90 días).
- **Interfaz:** `cxc/` con filtros y Excel; en el dashboard, total por cobrar.
- **Depende de:** PT-15.2
- **Hecho cuando:** el reporte de CxC cuadra con los saldos de las ventas.

### PT-28.3 ⬜ Dólares

- **Base:** moneda en cotizaciones, ventas y cobros (PEN o USD) con tipo de cambio del día registrado; los reportes convierten a soles.
- **Depende de:** PT-03.1
- **Hecho cuando:** una venta en USD se cobra en soles con el tipo de cambio del día.

---

## PT-14 · SUNAT en producción

### PT-14.1 ⬜ Homologar el proveedor

- **Tarea:** elegir el PSE/OSE, configurar URL y token en Vercel (nunca en el código), y pasar las pruebas del proveedor con boleta, factura y NC. Ajustar el adaptador de `src/lib/sistema/cpe/` a sus respuestas reales.
- **Depende de:** decisión del negocio sobre el proveedor ⏸
- **Hecho cuando:** una factura real queda aceptada por SUNAT.

### PT-14.2 ⬜ Comunicación de baja

- **Base:** anular un comprobante aceptado por baja (cuando corresponda) en lugar de NC, con su ticket y consulta de estado.
- **Depende de:** PT-14.1
- **Hecho cuando:** una baja queda aceptada en el ambiente de pruebas.

### PT-14.3 ⬜ XML y CDR guardados

- **Base:** guardar XML, CDR y PDF del proveedor en un bucket privado de Storage, con descarga desde la venta.
- **Depende de:** PT-14.1
- **Hecho cuando:** el CDR de una factura se descarga desde el sistema.

### PT-14.4 ⬜ Reenvío y pendientes

- **Base:** reintento automático de comprobantes pendientes y alerta de rechazados en el dashboard.
- **Depende de:** PT-14.1
- **Hecho cuando:** un pendiente se reenvía sin intervención.

---

## PT-19 · Crédito y cobranza ⏸

Solo si el negocio confirma que vende al crédito.

### PT-19.1 ⏸ Venta a crédito con cuotas

- **Base:** límite de crédito por cliente, plan de cuotas con vencimientos, bloqueo si supera el límite o tiene cuotas vencidas.
- **Depende de:** PT-28.2
- **Hecho cuando:** una venta a crédito genera sus cuotas.

### PT-19.2 ⏸ Cobranza

- **Base:** cobro de cuotas, mora, promesas de pago y gestiones registradas; reporte de morosidad.
- **Depende de:** PT-19.1
- **Hecho cuando:** el reporte de morosidad lista las cuotas vencidas.

### PT-19.3 ⏸ Castigo de deuda

- **Base:** solo admin castiga una deuda incobrable, con motivo; el cliente queda marcado como moroso.
- **Depende de:** PT-19.2
- **Hecho cuando:** el castigo queda en auditoría y en la ficha del cliente.
