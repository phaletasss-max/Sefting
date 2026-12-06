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

### PT-10.3 🟨 Cuentas bancarias y depósitos

- **Base:** `cuentas_bancarias` y sus movimientos: depósitos desde caja, cobros por transferencia, Yape y Plin a la cuenta, pagos a proveedores.
- **Interfaz:** saldo por cuenta y conciliación simple por mes.
- **Depende de:** PT-10.1
- **Hecho cuando:** un depósito sale de la caja y entra a la cuenta.

### PT-10.4 ✅ Medios de pago separados

- **Base:** distinguir `yape` y `plin` dentro de billetera (sin romper los cobros existentes, que quedan como billetera), con número de operación obligatorio.
- **Depende de:** —
- **Hecho cuando:** el cierre de caja suma Yape y Plin por separado.
- **Hecho:** migración `20261207070200_medios_yape_plin.sql`: `ventas_taller_cobros` y `devoluciones_mostrador_cobros` aceptan `yape` y `plin`; `registrar_cobro_taller` (redefinida, mismo comportamiento) exige número de operación para ambos y rechaza una operación repetida del mismo medio. `billetera` se sigue aceptando y mostrando como «Billetera digital (anterior)». `resumen_turnos_caja` agrega al final `cobros_tarjeta`, `cobros_transferencia`, `cobros_yape`, `cobros_plin` y `cobros_billetera`; el detalle del turno, el PDF del cierre y el Excel los muestran por separado. Se quitó la simulación `caja/medios`. Test: `scripts/caja-medios-erp.test.ts`.

## Adelanto web de administración

Historial de turnos con operador, estado, diferencia, fechas de apertura, perfiles de columnas y paginación. Evaluación auxiliar de reapertura solo admin, mismo día Lima, motivo y sin otro turno abierto. Simulación local de medios con Yape y Plin separados y operación obligatoria; billetera histórica independiente. No reabre ni crea cobros reales. Pendientes RPC y auditoría transaccional, persistencia y revisión manual.

## PT-10.3 — Adelanto web

Laboratorio admin de cuentas ficticias en PEN: depósitos, transferencias, cobros transferencia/Yape/Plin, pagos, saldos y conciliación mensual independiente por cuenta. Validación de importes, fondos, referencias repetidas y fechas. No crea cuentas ni asientos reales. Los datos son de sesión; pendientes tablas, RPC atómicas, RLS, auditoría y revisión autenticada. Las cuatro partes tienen adelanto web, 0/4 completas operativamente.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-10-caja-y-bancos-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).
