# PT-42 · Garantías y reingresos

| | |
|---|---|
| Estado | ⬜ pendiente |
| Prioridad | Media: calidad y costo |
| Zona | Zona 3 · Taller |
| Partes | 3 |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

Creado en la auditoría del 2026-12-24. No hay nada programado. Los nombres de tablas y funciones nuevas son una propuesta: compruébalos contra el código antes de empezar.

## Qué se encontró

- La garantía es una sola por OT (`garantia_dias` y `garantia_hasta`) y se muestra en la ficha del vehículo. No distingue entre mano de obra y repuestos.
- No existe el reclamo de garantía: un vehículo que vuelve por lo mismo se registra como una visita cualquiera, y no se sabe cuánto costó atenderlo.

## Partes

### PT-42.1 ⬜ Garantía por trabajo y repuesto

- **Qué hace:** Dar a cada línea entregada su propia garantía en días o kilómetros.
- **Base:** `garantias_erp`, creada al entregar a partir de las líneas realizadas; valor por defecto en el catálogo.
- **Interfaz:** Plazo editable antes de entregar; garantías vigentes en la ficha del vehículo y en el acta de salida.
- **Reglas:** La garantía entregada no cambia después. Vence por fecha o por kilometraje, lo que ocurra primero. Las OT anteriores conservan la suya.
- **Test:** Vencimiento por cada vía, trabajo diferido sin garantía y acta histórica sin cambios.
- **Depende de:** PT-23
- **Hecho cuando:** el acta de salida muestra el plazo de cada trabajo y repuesto.

### PT-42.2 ⬜ Reclamo y reingreso

- **Qué hace:** Registrar que un vehículo volvió por garantía y qué se decidió.
- **Base:** `reclamos_garantia_erp`: garantía, visita nueva, motivo y decisión (procede, no procede, cortesía) con quién la tomó.
- **Interfaz:** Al ingresar un vehículo con garantía vigente, el sistema lo avisa y permite abrir el reclamo.
- **Reglas:** Procede: la OT no se cobra al cliente, y sus repuestos y horas quedan como costo. No procede: sigue el flujo normal. Una garantía vencida solo la acepta administración.
- **Test:** Cada decisión, entrega sin saldo, consumo valorizado y permisos.
- **Depende de:** PT-42.1
- **Hecho cuando:** un reingreso por garantía se entrega sin cobro y con su costo registrado.

### PT-42.3 ⬜ Costo de las garantías

- **Qué hace:** Ver cuánto cuestan las garantías y dónde se repiten.
- **Base:** Consulta de solo lectura sobre los reclamos, los consumos y las horas.
- **Interfaz:** Reporte por mes, servicio, repuesto y proveedor, con Excel.
- **Reglas:** El costo lo ve solo administración. No reparte culpas por mecánico: muestra la OT de origen.
- **Test:** El total coincide con los movimientos del kardex.
- **Depende de:** PT-42.2
- **Hecho cuando:** la gerencia ve el costo del mes y los tres trabajos que más regresan.

## Por decidir

El negocio: plazos por defecto, si se cuentan kilómetros y qué pasa cuando el cliente trajo el repuesto.

## Al terminar este PT

Cuando todas sus partes estén ✅, renombra el archivo con `-listo.md` mediante `git mv`, cambia su estado y actualiza la tabla de [README.md](README.md).
