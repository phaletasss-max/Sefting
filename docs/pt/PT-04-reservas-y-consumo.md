# PT-04 · Reservas y consumo

| | |
|---|---|
| Estado | 🟡 en curso (2/3) |
| Prioridad | Fase 2 · Inventario, kardex y costo |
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

### PT-04.1 ✅ Reserva al aprobar

- **Base:** `reservas_stock_erp` (producto, almacén, cantidad, origen cotización u OT, estado activa → consumida o liberada). Aprobar una cotización reserva sus repuestos; rechazarla, vencerla o anularla libera la reserva.
- **Test:** disponible = físico − reservado; no se vende en mostrador lo reservado.
- **Depende de:** PT-03.2, PT-02.3
- **Hecho cuando:** un repuesto reservado no se puede vender en mostrador.

### PT-04.2 ✅ Consumo en la OT

- **Base:** los repuestos de taller (hoy en `20261203001200_repuestos_taller.sql`) salen como consumo código 10 al costo promedio y consumen la reserva.
- **Depende de:** PT-04.1, PT-01.3
- **Hecho cuando:** el kardex muestra el consumo con el número de OT.

### PT-04.3 ⬜ Disponible en pantallas

- **Interfaz:** inventario, venta de mostrador y cotización muestran físico, reservado y disponible.
- **Depende de:** PT-04.1
- **Hecho cuando:** las tres pantallas muestran el disponible.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-04-reservas-y-consumo-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).
