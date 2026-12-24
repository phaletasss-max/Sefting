# Gerencia (rol `admin`)

Volver al [índice del manual](README.md).

Ves todo el menú. Además de lo que hacen los demás puestos, te corresponde:

## 1. Configurar el sistema (Configuración)

- **Empresa**: razón social, RUC, dirección, teléfonos, cuentas bancarias y el **logo** que sale en los PDF (cotizaciones, actas, comprobantes).
- **Parámetros**: vigencia de las cotizaciones, descuento máximo, medios de pago activos, método de costeo y series de comprobantes. El IGV es 18 % y no se edita.
- **Catálogos**: puntos de revisión del acta, servicios (precio y tiempo estándar) y categorías de repuestos.

## 2. Personas y permisos (Seguridad y auditoría)

- Crea los usuarios de cada persona con su rol (`vendedor`, `mecanico`, `caja`, `admin`). Cada persona tiene su propio usuario.
- Desactiva a quien deja de trabajar en el taller (no se borra: su historial queda).
- La **auditoría** muestra quién hizo cada cambio y cuándo.

## 3. Decisiones que solo tú tomas

- **Autorizar entrega con saldo pendiente** en la visita, cuando el cliente se lleva el vehículo sin pagar todo.
- **Emitir nota de crédito** para corregir una venta con comprobante.
- **Comunicar baja** para anular ante SUNAT una boleta o factura aceptada sin nota de crédito, dentro de los 7 días desde su emisión: reserva la baja, **Enviar baja a SUNAT** y, si queda pendiente, **Consultar estado de la baja**. Aceptada, anula la venta para regresar repuestos y dinero.
- **Enviar por correo** (en la venta con comprobante aceptado, también caja): manda el PDF al correo registrado del cliente, con copia al buzón de archivo. Hasta 3 veces por comprobante. El estado de cuenta, las actas y la orden de compra tienen el mismo botón cuando el correo está conectado, hasta 3 veces al día cada uno.
- **Configuración → Correos enviados**: qué salió, a quién y quién lo pidió. Si un envío dice **Por revisar**, búscalo en la carpeta Enviados y marca **Sí salió** o **No está en Enviados**; en ese caso se puede enviar otra vez.
- **Devolución parcial de una venta con boleta o factura**: en cada propuesta, **Preparar nota de crédito parcial** (el motivo viene de la propuesta), **Enviar nota a SUNAT** y, si queda pendiente, **Consultar estado de la nota**. Cuando SUNAT la acepta aparece **Confirmar devolución**. Mientras haya notas parciales no se emite nota total ni baja.
- **Configuración → Interruptores operativos**: habilita con motivo las funciones que nacen apagadas (adicionales de la OT, devoluciones parciales, de taller y por banco). Cada cambio queda en el historial.
- Reabrir un turno de caja cerrado.
- Compras, recepciones y ajustes de stock (ver [almacen.md](almacen.md)).

## 4. Seguir el negocio

- **Dashboard**: ventas, cobros, utilidad y comparación por mes y año; exportable.
- **Ventas** con la vista **RUC** para lo declarado ante SUNAT y **Demo** para todo lo vendido.
- **Turnos de caja**: diferencias de arqueo por operador.
- **Cuentas por pagar** y estados de cuenta de clientes.
- **Diagnóstico**: confirma que la base tiene todas las actualizaciones aplicadas.

## 5. Operación

Los procedimientos de respaldo, restauración y monitoreo de errores están en [operacion.md](operacion.md).
