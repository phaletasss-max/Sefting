# PT-09 · Ventas completas

| | |
|---|---|
| Estado | 🟨 adelanto web |
| Prioridad | Fase 1 · Núcleo: cotización, caja, bancos, ventas, compras y régimen |
| Zona | Zona 2 · Comercial |
| Partes | 3 |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

Módulos: cotizaciones, ventas, descuentos y clientes. Estándar: [ESTANDAR_ERP.md § 2](../ESTANDAR_ERP.md#2-estándar-de-cotizaciones).

Código actual de la zona:

- Base: `cotizaciones` (en `20261202040630_0_taller.sql`: una por visita, `descripcion` y `subtotal`, IGV calculado), `20261203000400_ventas_taller.sql`, `20261203000800_ventas_mostrador.sql`, `20261203001100_devoluciones_mostrador.sql`, `20261203001900_correccion_registros.sql` (`editar_cotizacion`, anulación de ventas, `actualizar_cliente`), `20261203002000_notas_credito.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/cotizaciones/`, `ventas/` (`nueva`, `mostrador`, `[id]`, `[id]/devolucion`, `[id]/pdf`), `clientes/`, y la visita en `taller/visita/[id]/`.
- Lógica compartida: `src/lib/sistema/ventas.ts`, `src/lib/sistema/documentos-venta/`.
- Tests: `scripts/ventas-taller.test.ts`, `ventas-mostrador.test.ts`, `correccion-registros.test.ts`, `documentos-venta.test.ts`.

## Partes

### PT-09.1 🟨 Ventas suspendidas

- **Base:** guardar una venta de mostrador sin cobrar ni mover stock, y retomarla después (solo quien la creó o admin).
- **Interfaz:** botón «Suspender» y lista de suspendidas en `ventas/mostrador`.
- **Depende de:** —
- **Hecho cuando:** una venta suspendida se retoma y se cobra.

- **Adelanto web:** suspensión real de carritos en el formulario de mostrador, sessionStorage por operador/cliente, máximo 10 y caducidad 8 h. Recuperación con comprobación de venta ya registrada y actualización explícita de precios/stock antes de confirmar por el RPC existente. No reserva ni escribe al suspender. No comparte carritos entre equipos/usuarios, no ofrece recuperación admin de otros operadores, no es persistencia de negocio. Pendientes esquema/RLS/auditoría, manejo transaccional y prueba autenticada completa.

### PT-09.2 ⬜ Devolución parcial

- **Base:** devolver parte de las unidades de una venta (taller o mostrador), reponer stock al costo de salida y ajustar el saldo y los cobros.
- **Test:** devolver 1 de 3 unidades.
- **Depende de:** PT-01.3
- **Hecho cuando:** el stock sube 1 y la venta queda con 2 unidades.

### PT-09.3 ⬜ Nota de crédito parcial

- **Base:** la devolución parcial de una venta con comprobante aceptado emite una NC parcial (tipo 07 o 06 según el proveedor) por el importe devuelto.
- **Depende de:** PT-09.2, PT-14.1
- **Hecho cuando:** el proveedor acepta la NC parcial en el ambiente de pruebas.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-09-ventas-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).
