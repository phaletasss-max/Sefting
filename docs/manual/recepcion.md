# Recepción y ventas (rol `vendedor`)

Volver al [índice del manual](README.md).

Tu menú: Dashboard, Por hacer, Cotizaciones de servicio, Ventas, Clientes, Taller y vehículos, Existencias, Repuestos e insumos, Servicios y Reportes.

## 1. Recibir un vehículo

1. Entra a **Taller y vehículos** y busca la placa en **Vehículos**.
2. Si no aparece, abre **Registrar vehículo**: placa (sin guion), marca, modelo, año, kilometraje y el propietario. Si el cliente ya existe, el sistema lo reconoce por su DNI o RUC; si no, se crea con esos datos.
3. Abre el vehículo y, en **Registrar ingreso**, completa el kilometraje, combustible, motivo, problemas reportados y las fotos obligatorias.
4. Pulsa **Registrar recepción**: se abre la visita y la orden de trabajo. Es la **recepción preliminar** para el diagnóstico: todavía no es el acta de ingreso y no se firma.
5. Asigna el diagnóstico al mecánico. Cuando el cliente aprueba la cotización, en la visita pulsa **Emitir acta de ingreso**: revisión de cada punto, daños, llaves y quién entrega el vehículo. Recién entonces se firma (ver **Firmar en pantalla** abajo). El sistema no deja emitirla antes de la aprobación, y el PDF muestra la hora de recepción, la de emisión del acta y la de aprobación.

## 2. Cotizar

1. En la visita, la sección **Cotización** muestra el siguiente paso: **Registrar cotización global**.
2. También puedes hacerla desde **Cotizaciones de servicio** → **Nueva cotización**: elige el cliente, agrega repuestos y servicios del catálogo con su cantidad y precio, y revisa la vigencia (por defecto la que fijó gerencia).
3. Descarga el PDF y envíalo al cliente.
4. Cuando el cliente responde, registra la aprobación o el rechazo (con su motivo). Si hay que cambiar algo, usa **Corregir cotización**: queda una nueva versión y el historial.

## 3. Pasar el trabajo al taller

1. Con la cotización aprobada, verifica la orden existente, asignación y alcance del trabajo.
2. Descarga la **orden de trabajo** en PDF si el mecánico la usa en papel.
3. Sigue el avance en **Seguimiento del servicio** o en el **Tablero del taller**.

## 4. Registrar la venta

1. Cuando se aprueba el control de calidad, convierte la cotización aprobada en venta.
2. Pulsa **Registrar venta**: el sistema trae las líneas de la cotización aprobada. Revisa y guarda.
3. El cobro lo registra **Caja** (o tú, si gerencia te lo permite) desde la venta con **Registrar cobro**.
4. Para ventas sin vehículo (un repuesto suelto) usa **Ventas** → **Venta de mostrador**.
5. Una venta sin cobros se puede **Anular venta sin cobros** con motivo. Con cobros o comprobante, se corrige con **Emitir nota de crédito** o, dentro de los 7 días de emitido el comprobante, con **Comunicar baja** (gerencia).

## 5. Entregar el vehículo

1. Con la venta pagada (o con la entrega autorizada por gerencia), la visita habilita **Acta de salida y conformidad**.
2. Pulsa **Generar acta de salida y conformidad**. Para firmar en pantalla, en la visita abre **Firmar en pantalla** → **Preparar documento para firmar**, muestra al cliente el documento (**Ver el documento que se firma**) y recién entonces firma. Si el acta cambia antes de firmar, el sistema pide volver a generarlo. Cada firma queda unida a su **Documento firmado (original)**, con su huella SHA-256. También se puede imprimir y firmar en papel.
3. Si el cliente se lleva el vehículo sin hacer el trabajo, usa **Retirar el vehículo sin trabajo** → **Confirmar retiro y generar acta**.
4. Opcional: en el vehículo, **Programar próximo mantenimiento** (fecha o kilometraje).

## Consultas útiles

- **Clientes**: datos, vehículos, historial de compras y **Estado de cuenta**.
- **Existencias del taller**: cuánto hay de cada repuesto antes de cotizar.
- **Ventas**: filtra por fechas y por vista Demo/RUC; exporta a Excel.
