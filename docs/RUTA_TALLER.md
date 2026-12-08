# Ruta del taller en el ERP

Fecha: 2026-12-08 · Prueba que la recorre de punta a punta: [`scripts/ruta-taller.test.ts`](../scripts/ruta-taller.test.ts)

Esta es la ruta que sigue un vehículo en Sefting, en el orden que pidió el negocio. Cada paso indica quién lo hace, en qué pantalla y qué queda registrado. La prueba ejecuta los mismos pasos con las funciones de la base que usan las pantallas, con datos ficticios, y verifica el resultado de cada uno.

## Antes de empezar (una sola vez)

| Qué                                                                                                               | Quién         | Pantalla                                   |
| ----------------------------------------------------------------------------------------------------------------- | ------------- | ------------------------------------------ |
| Datos de la empresa (razón social, RUC, dirección) y logo. Sin RUC ni dirección no se emiten boletas ni facturas. | Administrador | Configuración → Datos de la empresa y logo |
| Series de comprobantes, vigencia de cotizaciones y formas de pago                                                 | Administrador | Configuración → Series y parámetros        |
| Puntos de revisión del acta y del control de calidad, servicios con precio                                        | Administrador | Configuración → Catálogos                  |
| Conexión con SUNAT (proveedor PSE/OSE, token, ambiente)                                                           | Administrador | Facturación → Conexión SUNAT               |

## La ruta

|   # | Paso                                                    | Quién                                        | Pantalla                                                                 | Qué queda registrado                                                                                                                                                                   |
| --: | ------------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
|   1 | El cliente llega: registro del cliente y del vehículo   | Recepción (vendedor)                         | Taller → Registrar vehículo                                              | Cliente (nombre, DNI o RUC, teléfono) y vehículo (placa, marca, modelo, año, color, kilometraje). Si el cliente ya existe, se reutiliza.                                               |
|   2 | Ingreso solo para revisar el carro                      | Recepción                                    | Ficha del vehículo → Registrar ingreso                                   | Visita y orden de trabajo con su número, kilometraje, combustible, motivo y problemas que cuenta el cliente. El acta de ingreso nace con esos datos y la revisión pendiente.           |
|   3 | Diagnóstico                                             | Mecánico asignado                            | Visita → Orden de trabajo («En diagnóstico») y su nota                   | Estado «En diagnóstico» y la nota del diagnóstico en la línea de tiempo.                                                                                                               |
|   4 | Cotización: servicios y repuestos con cantidad y precio | Vendedor                                     | Visita → Cotización del servicio                                         | Cotización con sus líneas, precios con IGV incluido, vigencia, condiciones y garantía. Se envía al cliente (PDF, WhatsApp o enlace de aprobación).                                     |
|   5 | Aprobación del cliente                                  | Vendedor, o el cliente desde su enlace       | Cotización → Aprobar                                                     | Visita «Aprobado» con la versión elegida. Los repuestos del inventario quedan reservados.                                                                                              |
|   6 | Acta de ingreso con los datos anteriores                | Recepción                                    | Visita → Acta de ingreso → Completar revisión del acta                   | Estado de cada punto, daños, llaves, objetos que deja, fotos y quién firma por el cliente. El kilometraje y el combustible son los del paso 2. Se imprime en PDF.                      |
|   7 | Orden de trabajo para los mecánicos                     | Vendedor asigna; mecánico trabaja            | Visita → Orden de trabajo; el mecánico usa «Mis órdenes»                 | Mecánico, instrucciones, garantía, tareas con cronómetro, repuestos consumidos del stock y fotos de avance.                                                                            |
|   8 | Control de calidad                                      | Vendedor o administrador                     | Taller → Control de calidad                                              | Puntos revisados; la orden queda «Terminado» y la visita «Listo».                                                                                                                      |
|   9 | Venta                                                   | Vendedor                                     | Cotización → Convertir a venta                                           | Venta con las mismas líneas y totales de la cotización aprobada.                                                                                                                       |
|  10 | Cobro                                                   | Caja                                         | Visita → Pendiente de cobro, o Caja                                      | Cobro en efectivo, tarjeta, transferencia, Yape o Plin dentro del turno de caja.                                                                                                       |
|  11 | Comprobante                                             | Administrador                                | Venta → Comprobante                                                      | Siempre se puede imprimir la **nota de venta interna** (sin validez tributaria). Para SUNAT se reserva una **boleta** (DNI) o una **factura** (RUC) y se envía al proveedor.           |
|  12 | Acta de salida y conformidad                            | Recepción                                    | Visita → Acta de salida y conformidad                                    | Kilometraje de salida, estado de cada punto comparado con el ingreso, conformidad del cliente o su observación, y firma. La entrega exige la venta cobrada o la autorización de saldo. |
|  13 | Historial y seguimiento                                 | Todos según su rol; el cliente por su enlace | Ficha del vehículo → Historial; Clientes → Historial; enlace del cliente | Visitas, actas, cotizaciones, ventas y la línea de tiempo de la orden. El cliente ve el avance y sus documentos en su enlace.                                                          |

## Lo que verifica la prueba

- El acta de ingreso nace en el paso 2 sin revisión y se completa en el paso 6, después de la aprobación, conservando kilometraje y combustible.
- La cotización usa un servicio y un repuesto del catálogo; aprobarla reserva el repuesto y el mecánico lo consume en su orden.
- La venta convertida tiene el total de la cotización (S/ 230.00 con IGV incluido) y se cobra en caja.
- La nota de venta interna se numera `NV01-…`; la factura pasa la revisión previa al envío y su contenido para el proveedor lleva tipo, serie, RUC del cliente y total.
- La entrega deja las dos actas, la salida conforme y el kilometraje nuevo en el vehículo.
- La línea de tiempo registra apertura, actas, asignación, notas, cotización, cobro y estados. El enlace del cliente muestra los estados (diagnóstico, esperando aprobación, reparación, control de calidad, terminado y entregado) y las dos actas.

La prueba no envía nada a SUNAT. Simula la respuesta del proveedor en el ambiente de pruebas. La conexión real se configura en Facturación → Conexión SUNAT y se valida con [SUNAT-ACTIVACION.md](SUNAT-ACTIVACION.md).
