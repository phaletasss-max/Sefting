# Paridad del sistema administrativo

Orden y etiquetas de pantallas tomados de `VIEWS` en el Apps Script local. La exportación de Usuarios contiene el rol admin. Las cuentas antiguas y los hashes quedan fuera de la migración. Vendedor, mecánico y caja se habilitan según el alcance solicitado. La configuración de permisos por equipo queda por validar con el taller.

## Pantallas

| Pantalla anterior       | Módulo nuevo     | Estado                                   |
| ----------------------- | ---------------- | ---------------------------------------- |
| Dashboard               | Inicio           | pendiente (indicadores), base hecha      |
| Punto de venta POS      | Ventas           | pendiente                                |
| Venta detallada         | Ventas           | pendiente                                |
| Ventas y cotizaciones   | Taller / Ventas  | pendiente                                |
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
| Mantenimientos     | Taller                   | pendiente                                     |
| Ventas             | Ventas                   | pendiente                                     |
| VentaItems         | Ventas                   | pendiente                                     |
| Suspendidas        | Ventas                   | pendiente                                     |
| Promociones        | Ventas                   | pendiente                                     |
| Deliveries         | Ventas                   | pendiente                                     |
| Devolucion         | Ventas                   | pendiente                                     |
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
