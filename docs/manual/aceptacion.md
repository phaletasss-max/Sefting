# PT-18.5 — Aceptación de capacitación (entorno de pruebas)

No usar datos reales, enviar mensajes a clientes reales ni emitir comprobantes de producción.

## Preparación

- Proyecto Supabase de pruebas con migraciones aprobadas y datos de ejemplo. Crear cuentas distintas para admin, vendedor, mecánico, caja y almacén.
- Preview conectada exclusivamente a ese proyecto. Verificar ambiente y SHA en Diagnóstico; mantener emisión real y automatismos apagados.
- Abrir Mi cuenta → Guía de trabajo con cada cuenta; verificar que no se ofrecen módulos de otros roles. No reutilizar una sesión de administración.
- Registrar fecha, SHA, navegador y evaluador. Las evidencias se guardan en almacenamiento privado, sin claves ni datos reales; no subirlas a Git.

## Escenario guiado

| Paso | Rol | Acción con datos ficticios | Evidencia esperada |
|---|---|---|---|
| 1 | vendedor | Usar guía y registrar ingreso de EJM001 | Visita/OT y acta inicial, combustible/km |
| 2 | vendedor + mecánico | Asignar diagnóstico y registrar hallazgo | Orden visible solo para mecánico autorizado; notas |
| 3 | vendedor | Cotizar servicio y repuesto; aprobar | Versión aprobada, reserva, PDF |
| 4 | vendedor | Completar revisión y firma de ingreso | Acta con referencia de cotización |
| 5 | mecánico | Ejecutar tarea, consumir repuesto y aportar evidencia | Tareas, consumo, foto; sin importes |
| 6 | vendedor | Control de calidad y convertir cotización | Orden lista, una venta con totales conciliados |
| 7 | caja | Abrir turno, registrar cobro y revisar saldo | Cobro correcto, saldo cero, arqueo |
| 8 | admin | Revisar documento interno o simulación fiscal | Sin emisión real, documento identificado |
| 9 | vendedor | Acta de salida y entrega | Llaves, servicios, conformidad e historial |
| 10 | almacén | Consultar físico/reservado/disponible y recepción de compra ficticia | Cantidades conciliadas; sin dinero ni costos |
| 11 | admin | Revisar auditoría, diagnóstico y reportes | Sin discrepancias; cerrar turno de prueba |

## Casos negativos

- Mecánico intenta leer ventas y costos: denegado; no debe ver órdenes ajenas.
- Almacén intenta abrir caja o configuración: denegado. La guía debe seguir disponible desde Mi cuenta.
- Caja intenta emitir un CPE o confirmar devolución administrativa: denegado.
- Vendedor intenta vender sin aprobación o superar saldo permitido: no debe generar duplicados ni alterar inventario indebidamente.

## Registro de aceptación

| Fecha | SHA | Evaluador | Rol | Pasos aprobados | Incidencias | Evidencia privada |
|---|---|---|---|---|---|---|
| Pendiente | — | — | — | — | — | — |

La prueba automatizada existente `scripts/ruta-taller.test.ts` cubre las funciones de base y PDF de la ruta principal con datos ficticios. La prueba de guías cubre enlaces y contenido por rol, no navegación autenticada real. Cierre oficial: una persona nueva realiza el ingreso y la venta usando solo la guía/manual y se registran los resultados y capturas.
