# PT-27 · Vehículo y cliente completos

|           |                                      |
| --------- | ------------------------------------ |
| Estado    | 🟨 en curso                          |
| Prioridad | Fase 3 · Taller                      |
| Zona      | Zona 2 · Comercial y Zona 3 · Taller |
| Partes    | 5                                    |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

**Zona 2 · Comercial.** Módulos: cotizaciones, ventas, descuentos y clientes. Estándar: [ESTANDAR_ERP.md § 2](../ESTANDAR_ERP.md#2-estándar-de-cotizaciones).

Código actual de la zona:

- Base: `cotizaciones` (en `20261202040630_0_taller.sql`: una por visita, `descripcion` y `subtotal`, IGV calculado), `20261203000400_ventas_taller.sql`, `20261203000800_ventas_mostrador.sql`, `20261203001100_devoluciones_mostrador.sql`, `20261203001900_correccion_registros.sql` (`editar_cotizacion`, anulación de ventas, `actualizar_cliente`), `20261203002000_notas_credito.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/cotizaciones/`, `ventas/` (`nueva`, `mostrador`, `[id]`, `[id]/devolucion`, `[id]/pdf`), `clientes/`, y la visita en `taller/visita/[id]/`.
- Lógica compartida: `src/lib/sistema/ventas.ts`, `src/lib/sistema/documentos-venta/`.
- Tests: `scripts/ventas-taller.test.ts`, `ventas-mostrador.test.ts`, `correccion-registros.test.ts`, `documentos-venta.test.ts`.

**Zona 3 · Taller.** Módulos: recepción, vehículos, órdenes de trabajo, salida y mantenimientos.

Código actual de la zona:

- Base: `20261202040630_0_taller.sql` (`visitas`, `ordenes_trabajo`, `actas`, `ingresar_visita`, `avanzar_visita`), `20261202040631_0_mantenimientos.sql`, `20261203000200_mantenimiento_desde_vehiculo.sql`, `20261203001200_repuestos_taller.sql`, `20261203002200_actas_revision.sql`, `20261203002300_entrega_con_saldo.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/taller/` (tablero, `vehiculo/[id]`, `visita/[id]`, `formulario-acta.tsx`), `actas/`, y el PDF en `src/lib/sistema/actas-pdf.ts`.
- Tests: `scripts/sistema-taller.test.ts`, `actas-revision.test.ts`, `sistema-mantenimiento.test.ts`, `registro-propietario.test.ts`.

Estados actuales de la visita: ingresado → cotizado → aprobado → en_proceso → listo → entregado.

## Partes

### PT-27.1 ✅ Datos de contacto y etiquetas

- **Base:** en `clientes`: `whatsapp`, `correo`, `direccion`, `notas_internas` y `etiquetas` (frecuente, flota, moroso, más las que se creen).
- **Interfaz:** edición en `clientes/` y filtro por etiqueta.
- **Test:** `correccion-registros`: se guardan y validan (correo válido, WhatsApp con prefijo 51).
- **Depende de:** —
- **Hecho cuando:** el listado de clientes filtra por etiqueta.
- **✅ 2026-12-05:** migración `20261207030300_clientes_contacto` (columnas de contacto y `etiquetas`, `actualizar_contacto_cliente` valida WhatsApp con prefijo 51, correo, dirección, notas y hasta 10 etiquetas normalizadas; `etiquetas_clientes` para el filtro). Sección «Contacto y etiquetas» en la ficha del cliente y filtro por etiqueta en el listado. Test en `clientes-contacto.test.ts` (separado de `correccion-registros` para no chocar con PT-15).

### PT-27.2 🟨 Historial completo del cliente

- **Interfaz:** en el cliente, pestañas de vehículos, cotizaciones, ventas, cobros y deuda pendiente.
- **Depende de:** PT-27.1, PT-15.2
- **Hecho cuando:** desde el cliente se llega a cualquier documento suyo.

- Implementación: historial paginado por pestañas (vehículos actuales e históricos, visitas/actas, cotizaciones y versiones, ventas/comprobantes, cobros y deuda). Sustituye el listado limitado a 50 ventas y la consulta previa de 500 visitas. Reutiliza el RPC estado_cuenta_cliente, sin inferir deuda ni exponer un enlace a ventas ajenas por aplicación externa de adelantos. Prueba de integración PGlite; pendiente revisión manual autenticada. Sin nuevas migraciones.

### PT-27.3 ✅ Datos técnicos

- **Base:** en `vehiculos`: `version`, `motor`, `combustible`, `transmision`.
- **Interfaz:** en el registro y la ficha del vehículo.
- **Depende de:** —
- **Hecho cuando:** se editan desde la ficha.
- **✅ 2026-12-05:** migración `20261207030400_vehiculos_datos_tecnicos` (versión, motor, combustible y transmisión con valores cerrados; `actualizar_ficha_vehiculo` para admin y vendedor). Campos en el registro del vehículo y formulario «Editar ficha técnica» en su ficha. Test en `vehiculo-ficha.test.ts`.

### PT-27.4 ✅ Varios propietarios

- **Base:** `propietarios_vehiculo` (vehículo, cliente, desde, hasta, principal); el `cliente_id` actual pasa a ser el principal.
- **Test:** `registro-propietario`: cambio de propietario conserva el historial del vehículo.
- **Depende de:** —
- **Hecho cuando:** un vehículo de flota muestra a la empresa y al conductor.
- **✅ 2026-12-05:** migración `20261207030500_propietarios_vehiculo` (vínculos con desde/hasta, propietario principal único y conductores o encargados; `cambiar_propietario_vehiculo`, `vincular_cliente_vehiculo`, `desvincular_cliente_vehiculo`; trigger que da principal a cada vehículo nuevo). Visitas y mantenimientos pasan a llave simple al vehículo para conservar el cliente de cada visita; un trigger exige que las visitas nuevas sean del propietario actual. Sección «Propietario y conductores» en la ficha del vehículo y vínculos en la ficha del cliente. Test en `registro-propietario.test.ts`.

### PT-27.5 ✅ SOAT y revisión técnica

- **Base:** vencimiento de SOAT y de revisión técnica en el vehículo; alertas a 30 días junto a los mantenimientos.
- **Depende de:** PT-27.3
- **Hecho cuando:** el tablero avisa de un SOAT por vencer.
- **✅ 2026-12-05:** migración `20261207030600_vehiculos_vencimientos` (`soat_vence` y `revision_tecnica_vence` en vehiculos; `actualizar_vencimientos_vehiculo` para admin y vendedor; `alertas_vehiculos(dias)` junta SOAT, revisión técnica y mantenimientos programados por fecha o kilometraje alcanzado). Sección «Vencimientos y mantenimientos» (30 días) en el tablero del taller y fechas con su formulario en la ficha del vehículo. Test en `vehiculos-vencimientos.test.ts`.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-27-vehiculo-y-cliente-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).
