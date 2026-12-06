# PT-10 · Caja y bancos

|           |                                                                      |
| --------- | -------------------------------------------------------------------- |
| Estado    | 🟨 adelanto web                                                      |
| Prioridad | Fase 1 · Núcleo: cotización, caja, bancos, ventas, compras y régimen |
| Zona      | Zona 4 · Caja y facturación                                          |
| Partes    | 4                                                                    |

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

### PT-10.1 ✅ Arqueo por denominación

- **Base:** al cerrar el turno se registran billetes y monedas por denominación (200, 100, 50, 20, 10 soles; 5, 2, 1, 0.50, 0.20, 0.10); la base calcula lo contado y la diferencia con lo esperado. Una diferencia exige explicación.
- **Interfaz:** formulario de cierre en `caja/` y PDF del arqueo.
- **Test:** `caja-erp`: cierre con diferencia sin explicación se rechaza.
- **Depende de:** —
- **Hecho cuando:** el cierre muestra contado, esperado y diferencia.

- **Hecho:** migración `20261207070000_arqueo_denominacion.sql`: tablas `caja_cierres` (un registro por cierre, con esperado, contado, diferencia, explicación y, si se reabre, quién, cuándo y por qué) y `caja_cierre_denominaciones`; función `cerrar_turno_caja_arqueo(id, turno, conteo, explicación)` que calcula lo contado en la base y rechaza una diferencia sin explicación. `cerrar_turno_caja(uuid,numeric)` se conserva para turnos cuadrados y ya no acepta diferencias. El detalle del turno muestra el formulario de conteo (con vista previa), el conteo guardado y la explicación; el PDF del cierre incluye el arqueo. Test: `scripts/caja-arqueo-erp.test.ts`.

### PT-10.2 ✅ Reabrir turno con aprobación

- **Base:** solo admin reabre un turno cerrado del mismo día, con motivo; queda en auditoría.
- **Depende de:** —
- **Hecho cuando:** un cajero no puede reabrir y el admin sí, con motivo.
- **Hecho:** migración `20261207070100_reabrir_turno_caja.sql`: `reabrir_turno_caja(turno, motivo)` solo para admin, turno cerrado hoy (Lima), sin otro turno abierto del operador. El cierre vigente queda en `caja_cierres` como reabierto (quién, cuándo, motivo); los cierres anteriores al arqueo se guardan como origen «anterior». En el detalle del turno, el admin ve «Reabrir turno» y el historial de cierres y reaperturas. Test: `scripts/caja-reapertura-erp.test.ts`.

### PT-10.3 ✅ Cuentas bancarias y depósitos

- **Base:** `cuentas_bancarias` y sus movimientos: depósitos desde caja, cobros por transferencia, Yape y Plin a la cuenta, pagos a proveedores.
- **Interfaz:** saldo por cuenta y conciliación simple por mes.
- **Depende de:** PT-10.1
- **Hecho cuando:** un depósito sale de la caja y entra a la cuenta.
- **Hecho:** migración `20261207070300_cuentas_bancarias.sql`: tablas `cuentas_bancarias` (saldo inicial a una fecha, solo PEN, medios de cobro que recibe), `movimientos_bancarios` (depósito desde caja, cobro, devolución de cobro, pago a proveedor, ingreso y egreso manual; se anulan con motivo) y `conciliaciones_bancarias`; vistas `resumen_cuentas_bancarias` (saldo) y `operaciones_banco_pendientes`. Funciones: `guardar_cuenta_bancaria`, `depositar_caja_banco` (retiro del turno + ingreso a la cuenta), `registrar_movimiento_banco`, `vincular_operacion_banco`, `anular_movimiento_banco`, `marcar_movimiento_conciliado`, `registrar_conciliacion_banco`. Los cobros por transferencia, tarjeta, Yape o Plin entran solos a la cuenta que tiene asignado ese medio; si no hay, quedan pendientes para vincular, igual que los pagos a proveedores no efectivos. Una devolución de cobro sale de la misma cuenta. Pantalla `caja/bancos` (admin) con saldos, movimientos del mes, conciliación y pendientes; depósito desde el detalle del turno. Se quitó el laboratorio ficticio. Test: `scripts/caja-bancos-erp.test.ts`.

### PT-10.4 ✅ Medios de pago separados

- **Base:** distinguir `yape` y `plin` dentro de billetera (sin romper los cobros existentes, que quedan como billetera), con número de operación obligatorio.
- **Depende de:** —
- **Hecho cuando:** el cierre de caja suma Yape y Plin por separado.
- **Hecho:** migración `20261207070200_medios_yape_plin.sql`: `ventas_taller_cobros` y `devoluciones_mostrador_cobros` aceptan `yape` y `plin`; `registrar_cobro_taller` (redefinida, mismo comportamiento) exige número de operación para ambos y rechaza una operación repetida del mismo medio. `billetera` se sigue aceptando y mostrando como «Billetera digital (anterior)». `resumen_turnos_caja` agrega al final `cobros_tarjeta`, `cobros_transferencia`, `cobros_yape`, `cobros_plin` y `cobros_billetera`; el detalle del turno, el PDF del cierre y el Excel los muestran por separado. Se quitó la simulación `caja/medios`. Test: `scripts/caja-medios-erp.test.ts`.

## Pendiente de decisión del negocio

- Qué cuentas bancarias existen, su saldo inicial y qué medio (transferencia, tarjeta, Yape, Plin) llega a cada una: se cargan desde `caja/bancos`.
- Cuentas en dólares: hoy solo se admiten soles.
- Los pagos con tarjeta llegan al banco netos de comisión; la comisión se registra como egreso manual.
- Configuración → Parámetros sigue mostrando «Billetera digital» como un solo medio activo; separar Yape y Plin ahí requiere ampliar `parametros_erp`.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-10-caja-y-bancos-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).
