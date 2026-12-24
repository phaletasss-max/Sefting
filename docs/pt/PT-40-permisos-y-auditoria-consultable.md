# PT-40 · Permisos completos y auditoría consultable

| | |
|---|---|
| Estado | ⬜ pendiente |
| Prioridad | Alta: control interno |
| Zona | Zona 6 · Administración y plataforma |
| Partes | 3 |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

Creado en la auditoría del 2026-12-24. No hay nada programado. Los nombres de tablas y funciones nuevas son una propuesta: compruébalos contra el código antes de empezar.

## Qué se encontró

- Seis acciones de la matriz figuran sin conectar (`acciones_sistema.conectada = false`): anular ventas, autorizar descuentos, aprobar cotizaciones, autorizar entrega con saldo, cancelar OT y reabrir caja. Ninguna migración posterior las activa.
- Las funciones de caja, cobros, ventas y taller deciden con el rol fijo. PT-12 está cerrado porque su criterio solo pedía conectar las funciones nuevas.
- `src/app/(sistema)/sistema/(panel)/seguridad/page.tsx` muestra los últimos 20 cambios, sin quién los hizo, sin filtros y sin los valores anterior y nuevo. El estándar pide una auditoría consultable.

## Partes

### PT-40.1 ⬜ Conectar las seis acciones pendientes

- **Qué hace:** Que la pantalla de permisos controle de verdad esas seis acciones.
- **Base:** Redefinir sus funciones con `privado.puede(...)`, partiendo de la última versión de cada una, y marcar `conectada`.
- **Interfaz:** Las seis dejan de verse bloqueadas en Permisos por acción. Los botones siguen el permiso y no el rol.
- **Reglas:** Los permisos iniciales son los de hoy: el día del cambio nadie gana ni pierde acceso. Los límites que no dependen del rol se mantienen.
- **Test:** Para cada acción: con permiso, sin permiso e intento denegado en auditoría.
- **Depende de:** PT-12
- **Hecho cuando:** quitar «Anular ventas» a un rol lo impide al instante.

### PT-40.2 ⬜ Acciones de caja, cobros y taller

- **Qué hace:** Llevar a la matriz lo que el negocio quiera delegar, por ejemplo cobrar, abrir turno, pagar a proveedores o consumir repuestos.
- **Base:** Primero la lista de funciones con rol fijo y la acción que les toca; después, una migración por módulo.
- **Interfaz:** Las acciones nuevas en la misma pantalla, agrupadas por módulo.
- **Reglas:** Configuración, cuentas, cierre contable y régimen siguen solo para administración. No se crea una acción por cada función, sino por decisión real.
- **Test:** La misma prueba de 40.1 por acción y las pruebas actuales sin cambios.
- **Depende de:** PT-40.1
- **Hecho cuando:** el negocio aprueba la lista y cada acción obedece a la matriz.

### PT-40.3 ⬜ Auditoría con búsqueda y detalle

- **Qué hace:** Responder quién cambió qué y cuándo.
- **Base:** `auditoria_erp(filtros, página)` de solo lectura para administración, con índices para fecha, tabla y registro.
- **Interfaz:** Seguridad → Auditoría: filtros por fecha, persona, módulo, operación y documento; detalle con antes y después; exportación a Excel.
- **Reglas:** Nombres en español en lugar de los de las tablas. Oculta huellas, códigos y datos de acceso. Nada se edita ni se borra.
- **Test:** Filtros, paginación, rol sin acceso y campos ocultos.
- **Depende de:** —
- **Hecho cuando:** se encuentra en menos de un minuto quién cambió el precio de un repuesto.

## Por decidir

El negocio: qué acciones de caja y taller quiere delegar, y a qué rol.

## Al terminar este PT

Cuando todas sus partes estén ✅, renombra el archivo con `-listo.md` mediante `git mv`, cambia su estado y actualiza la tabla de [README.md](README.md).
