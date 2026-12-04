# PT-19 · Crédito y cobranza ⏸

| | |
|---|---|
| Estado | ⏸ en espera de una decisión del negocio |
| Prioridad | Fase 5 · Administración y plataforma |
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

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-19-credito-y-cobranza-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).
