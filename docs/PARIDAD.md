# Paridad del sistema administrativo

## Prioridad de migración para la demo

El ZIP del ERP 360 Pro, los archivos de Apps Script y la transcripción de la llamada son referencias privadas. Se conservaron en la copia local. Los datos de usuarios, credenciales, auditoría y archivos originales quedan fuera del repositorio.

El sistema debe seguir por propietario y por placa las visitas, cotizaciones pendientes o aprobadas, órdenes para mecánicos sin precios, actas de ingreso y salida, operador, garantía y comprobantes. La operación incluye servicios de taller y venta de repuestos o accesorios. El registro de ventas, caja y ajustes de inventario debe quedar vinculado en el panel para evitar correcciones en una hoja externa.

Se cargaron la empresa, 631 entradas de catálogo (91 servicios, 537 almacenables y 3 combos), 24 clientes, 29 vehículos, 24 cabeceras de cotización y 15 cabeceras de venta. Las cabeceras se consultan desde el historial general, el cliente o la placa cuando existe evidencia del vínculo. Se conservaron códigos, fechas de Lima, estados e importes históricos. Se excluyó un cliente sin nombre válido y su vehículo. Doce cotizaciones tienen vínculo comprobado con placa. Tres cotizaciones convertidas tuvieron un cliente distinto al de la venta relacionada y quedaron sin vínculo por placa.

La apertura de inventario se dejó pendiente porque 20 filas con saldo apuntan a productos ausentes del export. Queda pendiente conciliar esas referencias, el detalle de ventas, pagos, mantenimientos y documentos PDF; los totales históricos no generan movimientos nuevos de caja, inventario ni SUNAT.

Orden y etiquetas de pantallas tomados de `VIEWS` en el Apps Script local. La exportación de Usuarios contiene el rol admin. Las cuentas antiguas y los hashes quedan fuera de la migración. Vendedor, mecánico y caja se habilitan según el alcance solicitado. La configuración de permisos por equipo queda por validar con el taller.

## Pantallas

| Pantalla anterior       | Módulo nuevo     | Estado                                   |
| ----------------------- | ---------------- | ---------------------------------------- |
| Dashboard               | Inicio           | pendiente (indicadores), base hecha      |
| Punto de venta POS      | Ventas           | fuera de alcance (mostrador)             |
| Venta detallada         | Ventas           | fuera de alcance (mostrador)             |
| Ventas y cotizaciones   | Taller / Ventas  | en curso (cotizaciones de servicio)      |
| Clientes y cobranzas    | Taller / Crédito | pendiente                                |
| Taller y vehículos      | Taller           | en curso (tablero, registro e historial) |
| Inventario y Kardex     | Inventario       | pendiente                                |
| Productos y precios     | Catálogo         | en curso (búsqueda)                      |
| Servicios               | Catálogo         | pendiente                                |
| Delivery y devoluciones | Ventas           | pendiente                                |
| Compras y proveedores   | Compras          | pendiente                                |
| Cuentas por pagar       | Finanzas         | pendiente                                |
| Caja y tesorería        | Caja             | pendiente                                |
| Reportes                | Reportes         | pendiente                                |
| Promociones             | Ventas           | pendiente                                |
| Seguridad y auditoría   | Acceso           | hecho (usuarios y auditoría de acceso)   |
| Configuración           | Configuración    | pendiente                                |

## Tablas

| Hoja anterior      | Módulo nuevo             | Estado                                        |
| ------------------ | ------------------------ | --------------------------------------------- |
| Clientes           | Taller                   | en curso (alta de propietario)                |
| Vehiculos          | Taller                   | en curso (alta, búsqueda e historial)         |
| Cotizaciones       | Taller                   | en curso (cotización de visita e IGV)         |
| Mantenimientos     | Taller                   | en curso (programación y avisos internos)     |
| Ventas             | Ventas                   | pendiente                                     |
| VentaItems         | Ventas                   | pendiente                                     |
| Suspendidas        | Ventas                   | pendiente                                     |
| Promociones        | Ventas                   | pendiente                                     |
| Deliveries         | Ventas                   | pendiente                                     |
| Devoluciones       | Ventas                   | pendiente                                     |
| DevolucionItems    | Ventas                   | pendiente                                     |
| Stock              | Inventario               | en curso (respaldo público)                   |
| Kardex             | Inventario               | pendiente                                     |
| Almacenes          | Inventario               | pendiente                                     |
| Transferencias     | Inventario               | pendiente                                     |
| TransferenciaItems | Inventario               | pendiente                                     |
| Conteos            | Inventario               | pendiente                                     |
| ConteoItems        | Inventario               | pendiente                                     |
| Productos          | Catálogo                 | en curso (catálogo y búsqueda)                |
| PuntosVenta        | Caja                     | pendiente                                     |
| Cajas              | Caja                     | pendiente                                     |
| SesionesCaja       | Caja                     | pendiente                                     |
| MovimientosCaja    | Caja                     | pendiente                                     |
| Pagos              | Caja                     | pendiente                                     |
| Gastos             | Caja                     | pendiente                                     |
| Creditos           | Crédito                  | pendiente                                     |
| Cuotas             | Crédito                  | pendiente                                     |
| GestionesCobranza  | Crédito                  | pendiente                                     |
| Proveedores        | Compras                  | pendiente                                     |
| OrdenesCompra      | Compras                  | pendiente                                     |
| OrdenesCompraItems | Compras                  | pendiente                                     |
| Recepciones        | Compras                  | pendiente                                     |
| CuentasPorPagar    | Finanzas                 | pendiente                                     |
| PagosProveedor     | Finanzas                 | pendiente                                     |
| CuentasFinancieras | Finanzas                 | pendiente                                     |
| MovimientosCuentas | Finanzas                 | pendiente                                     |
| IngresosPorTipo    | Finanzas                 | pendiente                                     |
| Correlativos       | Configuración            | pendiente                                     |
| Config             | Configuración            | en curso (ficha pública)                      |
| Sedes              | Acceso                   | hecho (estructura e importación local)        |
| Usuarios           | Acceso                   | hecho (Auth nuevo, sin importar credenciales) |
| Auditoria          | Acceso                   | en curso (acceso)                             |
| Hoja 1             | Sin módulo transaccional | inferido (hoja auxiliar, uso por confirmar)   |

## Reglas para las fases siguientes

- Ventas y cotización. Listas de precio, mínimo, IGV, descuentos, correlativos y plantillas.
- Inventario. Disponibilidad por almacén, stock negativo, ajustes autorizados y kardex.
- Taller. Responsable, garantía, próximo fecha y kilometraje. Los nombres de módulos nuevos se distinguen en el panel.
- Cartera y caja. Bloqueo, límites y días a crédito, sesiones ciegas y diferencias, vendedores y operadores.
- Conciliación y corte. Comparar ventas, stock, deudas y saldos antes de autorizar un cambio de operación.
