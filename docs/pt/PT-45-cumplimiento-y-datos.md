# PT-45 · Cumplimiento, datos personales e historial

| | |
|---|---|
| Estado | ⬜ pendiente |
| Prioridad | Media: confirmar alcance legal |
| Zona | Zona 6 · Administración y plataforma |
| Partes | 3 |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

Creado en la auditoría del 2026-12-24. No hay nada programado. Los nombres de tablas y funciones nuevas son una propuesta: compruébalos contra el código antes de empezar.

## Qué se encontró

- `docs/PENDIENTES.md` pide revisar el Libro de Reclamaciones. No hay página ni registro en el código, ni PT que lo recoja.
- Existe la página de privacidad, pero el ERP no tiene cómo atender un pedido de acceso o corrección de datos, ni un plazo escrito de conservación.
- El importador (`scripts/import-legacy.ts`) no carga los mantenimientos del sistema anterior. El plan por módulo lo da como pendiente.

## Partes

### PT-45.1 ⬜ Libro de Reclamaciones

- **Qué hace:** Recibir reclamos y quejas en la web y responderlos dentro del plazo.
- **Base:** `reclamaciones_erp` con numeración correlativa, datos del consumidor, detalle, respuesta y fechas. Escritura pública solo por el servidor, con límite de intentos.
- **Interfaz:** Página pública con constancia para el cliente, y bandeja para administración con los días que quedan.
- **Reglas:** La hoja enviada no se modifica ni se borra. Los campos, el plazo y el texto se toman de la norma vigente, con fuente y fecha.
- **Test:** Correlativo sin saltos ni repetidos, hoja incompleta, límite de intentos y lectura solo para administración.
- **Depende de:** confirmar los requisitos con un asesor legal
- **Hecho cuando:** un reclamo de prueba genera su constancia y avisa antes de vencer el plazo.

### PT-45.2 ⬜ Datos personales

- **Qué hace:** Atender pedidos de acceso o corrección, y conservar cada dato solo el tiempo necesario.
- **Base:** Registro del pedido y su respuesta, exportación de los datos de un cliente y ocultamiento de lo que no deba conservarse.
- **Interfaz:** «Datos personales» en la ficha del cliente, solo administración.
- **Reglas:** Ventas, comprobantes y auditoría exigidos por ley no se borran: se oculta el contacto. Incluye fotos, firmas y solicitudes de cita.
- **Test:** Exportación completa, ocultamiento sin romper ventas y permisos.
- **Depende de:** plazos confirmados por un asesor legal
- **Hecho cuando:** un pedido se atiende sin tocar la base y queda registrado.

### PT-45.3 ⏸ Historial de mantenimientos anterior

- **Qué hace:** Traer al ERP los mantenimientos del sistema anterior, solo para consulta.
- **Base:** Marca de origen «importado» en el historial, sin crear ventas, stock ni avisos antiguos.
- **Interfaz:** Se ve en la ficha del vehículo, señalado como importado.
- **Reglas:** Primero una simulación con reporte de placas sin vehículo. Repetirla no duplica. Los archivos quedan en `legacy-data/`, fuera del repositorio.
- **Test:** Archivo ficticio con repetidos y placas desconocidas.
- **Depende de:** decisión del negocio
- **Hecho cuando:** el historial de un vehículo antiguo se ve completo y sin duplicados.

## Por decidir

El negocio: si importa el historial anterior y quién responde los reclamos.

## Al terminar este PT

Cuando todas sus partes estén ✅, renombra el archivo con `-listo.md` mediante `git mv`, cambia su estado y actualiza la tabla de [README.md](README.md).
