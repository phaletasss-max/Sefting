# PT-41 · Citas y agenda del taller

| | |
|---|---|
| Estado | ⬜ pendiente |
| Prioridad | Media: cierra el circuito con la web |
| Zona | Zona 3 · Taller |
| Partes | 3 |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

Creado en la auditoría del 2026-12-24. No hay nada programado. Los nombres de tablas y funciones nuevas son una propuesta: compruébalos contra el código antes de empezar.

## Qué se encontró

- El formulario público `/cita` guarda en `solicitudes_cita` y abre WhatsApp, pero esa tabla no tiene pantalla en el ERP ni permiso de lectura para el personal. Si el cliente no termina de enviar el WhatsApp, nadie ve la solicitud.
- No hay agenda: las bahías y la fecha prometida se registran con el vehículo ya dentro.

## Partes

### PT-41.1 ⬜ Solicitudes de la web en el panel

- **Qué hace:** Ver y atender las solicitudes de cita que llegan por la web.
- **Base:** Estado de la solicitud (nueva, contactada, agendada, descartada con motivo), quién la atendió, y lectura para administración y ventas mediante función.
- **Interfaz:** Taller → Citas: lista de nuevas con botón de WhatsApp. Las no atendidas salen en «Por hacer».
- **Reglas:** Los datos del formulario no se modifican. Revisar que un fallo al guardar no se muestre al cliente como éxito.
- **Test:** Permisos por rol, cambio de estado y descarte sin motivo rechazado.
- **Depende de:** —
- **Hecho cuando:** una solicitud hecha en la web aparece en el panel aunque no llegue el WhatsApp.

### PT-41.2 ⬜ Agenda por día

- **Qué hace:** Programar citas por fecha, hora y servicio sin sobrepasar la capacidad.
- **Base:** `citas_erp` con cliente o contacto, placa, servicio, inicio, duración, estado y origen; capacidad por hora configurable.
- **Interfaz:** Vista de día y de semana, usable en celular, con crear, mover, cancelar y «no vino».
- **Reglas:** Avisa cuando una hora está llena y solo administración puede excederla. Horario en hora de Lima. Cancelar exige motivo.
- **Test:** Dos reservas a la vez del último cupo, hora pasada, reprogramación y cancelación.
- **Depende de:** PT-41.1
- **Hecho cuando:** la agenda del día siguiente muestra los vehículos esperados.

### PT-41.3 ⬜ De la cita al ingreso

- **Qué hace:** Abrir la visita con los datos de la cita, sin volver a escribirlos.
- **Base:** Vínculo único entre cita y visita, dentro de la función de ingreso.
- **Interfaz:** «Llegó» abre el ingreso con placa, cliente y motivo ya llenos.
- **Reglas:** Si la placa ya existe, usa ese vehículo y muestra su propietario para confirmarlo. Una cita genera una sola visita.
- **Test:** Vehículo existente, vehículo nuevo y doble clic.
- **Depende de:** PT-41.2
- **Hecho cuando:** una cita se convierte en ingreso sin escribir dos veces la placa.

## Por decidir

El negocio: horario de atención, cuántos vehículos se reciben por hora y si se confirma la cita al cliente.

## Al terminar este PT

Cuando todas sus partes estén ✅, renombra el archivo con `-listo.md` mediante `git mv`, cambia su estado y actualiza la tabla de [README.md](README.md).
