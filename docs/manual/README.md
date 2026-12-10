# Manual de usuario del ERP Sefting

Manual corto para el personal del taller. Cada puesto tiene su propia hoja: lee la tuya y, si cubres a un compañero, la suya.

| Puesto | Rol en el sistema | Hoja |
|---|---|---|
| Recepción y ventas | `vendedor` | [recepcion.md](recepcion.md) |
| Mecánico | `mecanico` | [mecanico.md](mecanico.md) |
| Caja | `caja` | [caja.md](caja.md) |
| Almacén | `almacen` (stock y recepción); `admin` (compras y ajustes) | [almacen.md](almacen.md) |
| Gerencia | `admin` | [gerencia.md](gerencia.md) |

## Entrar al sistema

1. Abre la dirección del panel (termina en `/sistema`) en el navegador del celular o la computadora.
2. Escribe tu correo y tu contraseña. La primera vez el sistema te pide cambiar la contraseña temporal.
3. Si eres administrador, también te pide el código de 6 dígitos de tu aplicación de autenticación (TOTP).
4. El menú de la izquierda (o el botón de menú en el celular) muestra solo los módulos de tu rol.

Abre **Mi cuenta → Guía de trabajo** para consultar los pasos de tu rol.

Nunca compartas tu usuario: todo lo que haces queda registrado con tu nombre en la auditoría.

## Reglas que valen para todos

- **Nada se borra.** Si algo quedó mal, se **anula** con un motivo o se corrige con un movimiento contrario. El historial queda.
- Los montos se calculan en el sistema (IGV 18 % incluido). No hace falta sumar a mano.
- Si un formulario muestra un mensaje en rojo, dice qué corregir. Lo que escribiste no se pierde.
- Cada listado con datos tiene **Exportar a Excel**: descarga lo que estás viendo, con los mismos filtros.
- En Ventas, la vista **Demo** muestra todas las ventas y la vista **RUC** solo las que tienen comprobante aceptado por SUNAT.

## El recorrido de un vehículo (resumen)

1. **Recepción** registra el vehículo e ingreso; se abre la OT y el acta con revisión pendiente. Se asigna diagnóstico.
2. **Recepción** registra la cotización; el cliente la aprueba o la rechaza.
3. **Recepción** completa el acta, asigna el trabajo y confirma el alcance aprobado.
4. **Mecánico** registra tareas y consumo y pasa a control de calidad; recepción o administración lo aprueba.
5. **Recepción** registra la venta del servicio; **Caja** registra el cobro.
6. **Recepción** genera el acta de salida y conformidad y entrega el vehículo.

## Practicar sin riesgo

Para capacitar a una persona nueva se usa un **proyecto de pruebas**, nunca el sistema real. El responsable del proyecto carga ahí los datos ficticios de `supabase/datos-ejemplo.sql` (clientes, vehículos con placas `EJM001` a `EJM004`, repuestos y servicios de ejemplo). Las instrucciones están en el encabezado de ese archivo.

## Capturas

Las capturas de pantalla de cada paso se agregan en `docs/manual/capturas/` cuando el proyecto de pruebas esté publicado (requiere sus credenciales). Mientras tanto, los nombres de botones y secciones de estas hojas son los mismos que se ven en pantalla.

[Guion de aceptación PT-18.5](aceptacion.md) (pendiente de ejecución con usuarios nuevos).
