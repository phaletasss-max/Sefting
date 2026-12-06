# PT-15 · Clientes completos

| | |
|---|---|
| Estado | ✅ listo |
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

### PT-15.1 ✅ Fusión de duplicados

- **Base:** `fusionar_clientes(p_conservar, p_eliminar)` (solo admin): mueve vehículos, visitas, ventas y cotizaciones al cliente conservado y desactiva el otro, con auditoría.
- **Test:** después de fusionar, el cliente conservado tiene todo el historial.
- **Depende de:** —
- **Hecho cuando:** se fusionan dos clientes desde `clientes/`.

- **Hecho:** migración `20261207080300_fusion_clientes.sql`: `fusionar_clientes(conservar, duplicado, motivo)` (solo admin, motivo obligatorio) mueve vehículos (cerrando el vínculo de propietario repetido), visitas (con sus actas, órdenes y cotizaciones, por claves foráneas `on update cascade`), ventas de taller y mostrador, adelantos y toda columna `cliente_id` o clave foránea a `clientes`; el duplicado no se borra: queda inactivo y marcado `fusionado_en`, sin poder reactivarse, y hereda al conservado el documento y los datos de contacto que le falten. Cada fusión queda en `fusiones_clientes` con los conteos movidos y en la auditoría. `buscar_duplicados_cliente` propone candidatos por documento, nombre o teléfono. Interfaz en `clientes/[id]`: sección «Fusionar duplicado» (admin) y aviso en el cliente fusionado. Test `scripts/fusion-clientes.test.ts`.
  - Pendiente de decisión: si ambos clientes tienen documento distinto, el conservado mantiene el suyo y el del duplicado queda solo en el registro fusionado.

### PT-15.2 ✅ Estado de cuenta

- **Base:** saldo por cliente (ventas − cobros − notas de crédito) y movimientos por fecha.
- **Interfaz:** pestaña «Estado de cuenta» en el cliente, con PDF.
- **Depende de:** —
- **Hecho cuando:** el saldo del cliente cuadra con sus ventas y cobros.

- **Hecho:** migración `20261207080100_estado_cuenta.sql`: `estado_cuenta_cliente(cliente, desde, hasta)` (admin, vendedor y caja) calcula en la base, sin límite de registros, ventas, anulaciones (con la nota de crédito aceptada), cobros, devoluciones, adelantos recibidos, aplicados y devueltos, saldo anterior, saldo acumulado por movimiento, saldo pendiente de ventas, saldo a favor y comprueba que cuadren (`cuadra`). Pantalla `clientes/[id]/estado-cuenta` con filtro de fechas y PDF con el mismo periodo. Test `scripts/estado-cuenta.test.ts`.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-15-clientes-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).
