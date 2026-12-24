# PT-46 · Aceptación en navegador y rendimiento

| | |
|---|---|
| Estado | ⬜ pendiente |
| Prioridad | Alta: condiciona el cierre de otros PT |
| Zona | Zona 6 · Administración y plataforma |
| Partes | 3 |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

Creado en la auditoría del 2026-12-24. No hay nada programado. Los nombres de tablas y funciones nuevas son una propuesta: compruébalos contra el código antes de empezar.

## Qué se encontró

- Las pruebas automáticas cubren la base y la lógica. No hay ninguna que abra las pantallas: `package.json` no incluye una herramienta de navegador.
- Muchas partes 🟨 esperan un «recorrido autenticado» que nadie tiene asignado.
- El estándar pide que un listado con 1 000 registros cargue en menos de 2 segundos. No hay medición registrada.

## Partes

### PT-46.1 ⬜ Recorridos por rol

- **Qué hace:** Probar en un navegador real los flujos principales de cada rol.
- **Base:** Proyecto de pruebas con las migraciones y `supabase/datos-ejemplo.sql`. Nunca producción.
- **Interfaz:** No cambia pantallas. Agrega pruebas de navegador: ingreso → cotización → OT → venta → cobro → entrega; compra → recepción → pago; turno de caja; permisos por rol.
- **Reglas:** Usuarios ficticios y claves fuera del repositorio. Se ejecutan en CI y guardan captura solo si fallan.
- **Test:** La propia parte.
- **Depende de:** un proyecto Supabase de pruebas
- **Hecho cuando:** los recorridos pasan en CI y cada parte que los esperaba queda anotada.

### PT-46.2 ⬜ Revisión visual y de accesibilidad

- **Qué hace:** Revisar cada pantalla en celular y escritorio, en tema claro y oscuro.
- **Base:** Sin cambios.
- **Interfaz:** Lista de las pantallas con su resultado. Contraste, foco visible, uso con teclado, textos cortados y tablas en celular.
- **Reglas:** Lo encontrado se corrige en el PT del módulo; aquí solo queda el registro.
- **Test:** Revisión automática de accesibilidad en las pantallas principales.
- **Depende de:** PT-46.1
- **Hecho cuando:** todas las pantallas del panel tienen fecha de revisión y ninguna falla grave abierta.

### PT-46.3 ⬜ Rendimiento con datos reales

- **Qué hace:** Medir los listados y reportes con el volumen que tendrá el taller.
- **Base:** Datos ficticios: 1 000 clientes, 5 000 ventas y 50 000 movimientos. Índices nuevos solo donde la medición los pida.
- **Interfaz:** Corregir los listados que superen el límite.
- **Reglas:** Se mide antes y después, en el proyecto de pruebas.
- **Test:** Tiempo de las consultas principales con ese volumen.
- **Depende de:** PT-46.1
- **Hecho cuando:** los listados cargan en menos de 2 segundos y la medición queda documentada.

## Por decidir

El negocio: crear el proyecto de pruebas, que necesita la cuenta del responsable.

## Al terminar este PT

Cuando todas sus partes estén ✅, renombra el archivo con `-listo.md` mediante `git mv`, cambia su estado y actualiza la tabla de [README.md](README.md).
