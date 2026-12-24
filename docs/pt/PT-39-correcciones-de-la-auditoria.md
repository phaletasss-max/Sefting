# PT-39 · Correcciones de la auditoría

| | |
|---|---|
| Estado | 🟨 en curso |
| Prioridad | Alta: afecta el trabajo diario |
| Zona | Zonas 2, 4 y 5 · Compras, caja y clientes |
| Partes | 5 |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

Creado en la auditoría del 2026-12-24. Programada la 39.2. Los nombres de tablas y funciones nuevas son una propuesta: compruébalos contra el código antes de empezar.

## Qué se encontró

- `proveedores_erp` solo se crea. La única actualización que existe es la del correo (`20261224100000_correo_documentos`): un nombre, RUC o contacto mal escrito no se puede corregir ni desactivar.
- `src/app/(sistema)/sistema/(panel)/taller/page.tsx` carga los primeros 250 clientes por nombre para elegir propietario, sin avisar. Con más clientes, los demás no aparecen en la lista; solo se llega desde la ficha del cliente.
- `stock_critico_erp` (última versión en `20261207100300_rol_almacen`) compara el mínimo con el saldo físico y no resta lo reservado, aunque llama «disponible» a esa columna.
- `pagar_compra_erp` y `pagar_cxp_manual` aceptan efectivo, tarjeta, transferencia y billetera, pero no Yape ni Plin, que los cobros ya separan.
- `liberar_adelanto` cierra el adelanto al pasarlo a saldo a favor. Después no hay función para devolver ese dinero al cliente.

## Partes

### PT-39.1 ⬜ Corregir y desactivar proveedores

- **Qué hace:** Editar nombre, RUC y contacto de un proveedor, y desactivarlo con motivo.
- **Base:** Columnas de estado en `proveedores_erp`, `editar_proveedor_erp` y `cambiar_estado_proveedor_erp`, con el permiso `proveedor.gestionar`.
- **Interfaz:** En Compras, lista de proveedores con búsqueda, «Corregir» y «Desactivar».
- **Reglas:** El RUC no se repite y se valida su dígito. Las órdenes ya hechas conservan el nombre con el que se emitieron. Un proveedor inactivo no se ofrece en órdenes nuevas, pero se le puede pagar lo pendiente.
- **Test:** RUC repetido, rol sin permiso, orden anterior sin cambios y pago a un proveedor inactivo.
- **Depende de:** —
- **Hecho cuando:** un RUC mal escrito se corrige desde la pantalla y queda en auditoría.

### PT-39.2 🟨 Elegir propietario entre todos los clientes

- **Qué hace:** Buscar al propietario por nombre, documento o teléfono al registrar un vehículo, y avisar en cualquier lista que se corte.
- **Base:** Sin cambios: usa la vista `clientes_busqueda_erp`.
- **Interfaz:** Buscador en lugar de la lista fija. Revisar los demás `.limit(...)` del panel: los que puedan cortar datos muestran cuántos hay y cómo ver el resto.
- **Reglas:** La búsqueda ocurre en el servidor y respeta el acceso del rol. No ofrece clientes inactivos.
- **Test:** Con 300 clientes se encuentra el último; un cliente inactivo no aparece.
- **Depende de:** —
- **Hecho cuando:** se registra un vehículo de un cliente que está más allá del puesto 250.
- **Avance 2026-12-24 (sin SQL):** `taller/buscar-cliente.tsx` busca en todo el directorio por nombre, documento, teléfono o placa. Reemplaza la lista de 250 en el registro del vehículo, el filtro de vehículos, «Cambiar propietario» y «Agregar conductor»; las dos últimas tenían la misma falla. Test: `scripts/buscar-cliente.test.ts`, con 300 clientes.
- **Listas cortadas:** `AvisoCorte` dice cuántos registros hay en vehículos, bancos, adelantos del turno, transferencias, conteos, cuentas sin compra y ventas en dólares. «Mis órdenes» trae las abiertas del mecánico aparte de las cerradas: antes miraba solo las 60 últimas. El conteo físico lee las categorías de todos los repuestos.
- **Falta para ✅:** registrar un vehículo en el navegador con un usuario real.

### PT-39.3 ⬜ Stock crítico que resta lo reservado

- **Qué hace:** Avisar por lo que de verdad se puede usar: físico menos reservado.
- **Base:** Reemplazar `stock_critico_erp` con una migración nueva, con el mismo cálculo de `existencias_disponibles_erp`.
- **Interfaz:** Tablero, «Por hacer» y la orden precargada muestran físico, reservado y disponible.
- **Reglas:** La cantidad sugerida parte del disponible. Lo que ya está en una orden por recibir se muestra aparte, para no pedirlo dos veces.
- **Test:** 10 en stock, 8 reservados y mínimo 5 sale como crítico; al liberar la reserva deja de salir.
- **Depende de:** PT-04
- **Hecho cuando:** un repuesto reservado para una OT aparece como crítico antes de agotarse.

### PT-39.4 ⬜ Yape y Plin en pagos a proveedores

- **Qué hace:** Registrar pagos a proveedores con Yape o Plin, igual que los cobros.
- **Base:** Ampliar las restricciones de medio en `pagos_proveedor_erp` y `pagos_cxp_manual_erp`, sus dos funciones y `parametros_erp`. «Billetera» se conserva solo para lo anterior.
- **Interfaz:** Opciones separadas en Compras, Cuentas por pagar y Parámetros.
- **Reglas:** Piden número de operación. El pago aparece entre los que faltan vincular a una cuenta bancaria.
- **Test:** Pago con Yape sin número rechazado, saldo correcto, vínculo al banco y asiento contable cuadrado.
- **Depende de:** PT-10.3, PT-10.4
- **Hecho cuando:** un pago por Yape se concilia con la cuenta que lo recibió.

### PT-39.5 ⬜ Devolver después un saldo a favor

- **Qué hace:** Devolver al cliente, en todo o en parte, un saldo a favor que ya no va a usar.
- **Base:** `devoluciones_saldo_favor_erp` y `devolver_saldo_favor_erp`. Efectivo: retiro del turno abierto. Otro medio: referencia obligatoria.
- **Interfaz:** «Devolver» en el saldo a favor del cliente, con su comprobante interno en PDF.
- **Reglas:** Solo administración. No supera el disponible y bloquea el adelanto mientras calcula, para que no se use dos veces.
- **Test:** Devolución parcial, exceso, dos a la vez, caja cerrada, y estado de cuenta y libro diario cuadrados.
- **Depende de:** PT-28.1
- **Hecho cuando:** el saldo a favor baja, la caja cuadra y el estado de cuenta muestra la devolución.

## Por decidir

El negocio: si un proveedor desactivado puede reactivarlo cualquier administrador y qué datos adicionales se necesitan (teléfono, cuenta bancaria).

## Al terminar este PT

Cuando todas sus partes estén ✅, renombra el archivo con `-listo.md` mediante `git mv`, cambia su estado y actualiza la tabla de [README.md](README.md).
