# Planes de trabajo (PT) del ERP Sefting

Fecha: 2026-12-14 · Estándar que los origina: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Avance por módulo: [PLAN_ERP.md](../PLAN_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

Hay **38 planes de trabajo** (PT-01 a PT-38), con **141 partes** en total según la tabla. Los porcentajes de este párrafo son del corte del 2026-12-19, sobre 111 partes. **15 PT están terminados en `main`** y 72 de las 111 partes están cerradas formalmente (64.86 %, redondeado a 65 %). El avance técnico construido se mide por separado en [ESTADO.md](../ESTADO.md): backend 92 % y frontend 91 %; no equivale a aceptación formal. Los paquetes pendientes de aplicación están en [SQL_PENDIENTES.md](../SQL_PENDIENTES.md).

Cada PT es un archivo. Cada parte de un PT es el trabajo de una sesión: se programa, se prueba y se valida sola, con su propio commit.

## Regla del nombre `-listo.md`

- Mientras un PT tenga partes pendientes, su archivo se llama `PT-NN-nombre.md`.
- Cada parte terminada y validada se marca ✅ dentro del archivo.
- Cuando **todas** sus partes están ✅, el archivo se renombra con `git mv` a `PT-NN-nombre-listo.md`, su estado pasa a «✅ listo» y se actualiza la tabla de abajo.
- Así, `ls docs/pt/*-listo.md` muestra lo terminado y el resto es lo pendiente.

## Prioridad revisada: flujo completo del taller

Prevalece [FLUJO_TALLER_PRIORIDAD.md](../FLUJO_TALLER_PRIORIDAD.md): retomar PT-03, PT-21, PT-23 y ampliación del PT-20 antes de otros módulos. El cierre histórico del PT-20 sigue documentado, la ampliación solicitada no está cerrada.

## Prioridad: primero el núcleo del ERP del taller

El taller necesita primero lo que mueve el dinero y los documentos: **cotización, caja, bancos, ventas, compras y el régimen tributario**. Las actas de ingreso y de salida ya están hechas (PT-20).

### Fase 1 · Núcleo, en este orden

1. **Cotización con líneas** (el taller cotiza cada vehículo): PT-03.1 → 03.2 → 03.3 → 03.4 → 03.5 → 03.6 → 03.7.
2. **Caja y bancos:** PT-10.1 (arqueo) → 10.2 (reabrir con aprobación) → 10.4 (Yape y Plin separados) → 10.3 (cuentas bancarias y depósitos).
3. **Cobros:** PT-28.1 (adelantos, para vehículos que se quedan días y repuestos que hay que comprar) → PT-15.2 (estado de cuenta) → PT-28.2 (cuentas por cobrar) → PT-28.3 (dólares).
4. **Ventas:** PT-09.1 (ventas suspendidas).
5. **Compras:** PT-08.1 (orden de compra con aprobación) → PT-08.4 (CxP manual e historial de precios).
6. **Régimen tributario:** PT-32.1 → 32.2 → 32.3 → 32.4 → 32.5.
7. **Contabilidad:** PT-33.1 → 33.2 → 33.3 → 33.4 → 33.5.

Las partes de estos PT que dependen del kardex valorizado (PT-08.2, 08.3, 09.2 y 09.3) se hacen en la Fase 2, después de PT-01.3.

### Fases siguientes

- **Fase 2 · Inventario, kardex y costo:** PT-01 → PT-02 → PT-04 → PT-07 → PT-05 → PT-06, y luego las partes pendientes de PT-08 y PT-09.
- **Fase 3 · Taller:** PT-21 → PT-16 → PT-22 → PT-23 → PT-27 → PT-17.
- **Fase 4 · Cliente y comunicación:** PT-24 → PT-25 → PT-26.
- **Fase 5 · Administración y plataforma:** PT-11, PT-12, PT-13, PT-14, PT-15.1, PT-18, PT-29, PT-30, PT-31 y PT-19 (en espera de que el negocio confirme si vende al crédito).

### Fase 6 · Automatización (pedido del 2026-12-23)

Reportes automáticos, Gmail, avisos y trabajo de contador. Por decisión del negocio, **Supabase va al final**: primero lo que funciona con la base actual.

| Orden | Partes | Resultado | Supabase |
| ----: | ------ | --------- | -------- |
| 1 | PT-34.1 | Gmail conectado para cotizaciones y comprobantes | No |
| 2 | PT-35.1 → 36.1 | Centro de reportes y bandeja «Por hacer» | No |
| 3 | PT-37.1 → 37.5 | Leer facturas XML y flujo de caja proyectado | No |
| 4 | PT-38.1 | Columnas en todos los listados | No |
| 5 | Aplicar PT-33 | Se activa la contabilidad; después, PT-35.2 (comparativo) | **Sí** |
| 6 | PT-34.2 → 34.3 → 34.4 | Más documentos, bandeja de correos y avisos al cliente | **Sí** |
| 7 | PT-35.3 → 35.4 → 35.5 → 36.3 | Reportes programados, paquete al contador y resumen diario | **Sí** |
| 8 | PT-37.2 → 37.3 → 37.4 → 36.2 | Extracto bancario, activos, asientos fijos y calendario tributario | **Sí** |
| 9 | PT-38.2 → 38.3 | Vistas guardadas e importación desde Excel | **Sí** |
| — | PT-37.6 y 34.5 | SIRE (falta un archivo real) y lectura de Gmail (falta decisión) | 37.6 no, 34.5 sí |

Construidos el 2026-12-23: los pasos 1 a 4 y el 7 completos, y el comparativo del paso 5. El 2026-12-24: PT-34.2 y 34.3, del paso 6. Los que usan Supabase esperan que se aplique su SQL.

El SQL de los pasos 6 a 9 se escribe y prueba en el repositorio, y se aplica en paquetes cuando el responsable lo autorice.

Dentro de cada fase, una parte solo se empieza si las de su línea «Depende de» ya están ✅.

## Todos los PT

| PT                                                                                                | Fase  | Partes |  ✅ | Estado |
| ------------------------------------------------------------------------------------------------- | ----- | -----: | --: | ------ |
| [PT-01 · Kardex valorizado](PT-01-kardex-valorizado-listo.md)                                     | 2     |      5 |   5 | ✅     |
| [PT-02 · Maestro de inventario](PT-02-maestro-inventario-listo.md)                                | 2     |      4 |   4 | ✅     |
| [PT-03 · Cotizaciones con líneas](PT-03-cotizaciones.md)                                          | 1     |      7 |   5 | 🟨     |
| [PT-04 · Reservas y consumo](PT-04-reservas-y-consumo-listo.md)                                   | 2     |      3 |   3 | ✅     |
| [PT-05 · Transferencias entre almacenes](PT-05-transferencias-listo.md)                           | 2     |      2 |   2 | ✅     |
| [PT-06 · Conteo físico](PT-06-conteo-fisico.md)                                                   | 2     |      3 |   2 | 🟨     |
| [PT-07 · Costo de ventas y utilidad](PT-07-costo-de-ventas-y-utilidad.md)                         | 2     |      4 |   3 | 🟨     |
| [PT-08 · Compras completas](PT-08-compras.md)                                                     | 1     |      4 |   2 | 🟨     |
| [PT-09 · Ventas completas](PT-09-ventas.md)                                                       | 1     |      4 |   1 | 🟨     |
| [PT-10 · Caja y bancos](PT-10-caja-y-bancos-listo.md)                                             | 1     |      4 |   4 | ✅     |
| [PT-11 · Configuración](PT-11-configuracion.md)                                                   | 5     |      7 |   3 | 🟨     |
| [PT-12 · Permisos por acción](PT-12-permisos-por-accion-listo.md)                                 | 5     |      3 |   3 | ✅     |
| [PT-13 · Demo/RUC y Excel en todo el sistema](PT-13-demo-ruc-y-excel.md)                          | 5     |      3 |   2 | 🟨     |
| [PT-14 · SUNAT en producción](PT-14-sunat-en-produccion.md)                                       | 5     |      6 |   0 | 🟨     |
| [PT-15 · Clientes completos](PT-15-clientes-listo.md)                                             | 5     |      2 |   2 | ✅     |
| [PT-16 · Evidencia: fotos, diagrama y firma](PT-16-evidencia-fotos-y-firma-listo.md)              | 3     |      4 |   4 | ✅     |
| [PT-17 · Recordatorios de mantenimiento](PT-17-recordatorios-mantenimiento.md)                    | 3     |      2 |   1 | 🟨     |
| [PT-18 · Operación](PT-18-operacion.md)                                                           | 5     |      5 |   1 | 🟨     |
| [PT-19 · Crédito y cobranza ⏸](PT-19-credito-y-cobranza.md)                                       | 5     |      3 |   0 | ⏸      |
| [PT-20 · Actas de ingreso y salida, y entrega con saldo resuelto](PT-20-actas-y-entrega-listo.md) | Hecho |      2 |   2 | ✅     |
| [PT-21 · Orden de trabajo completa](PT-21-orden-de-trabajo-listo.md)                              | 3     |      5 |   5 | ✅     |
| [PT-22 · Tareas y productividad](PT-22-tareas-y-productividad-listo.md)                           | 3     |      3 |   3 | ✅     |
| [PT-23 · Control de calidad y repuestos reemplazados](PT-23-control-de-calidad-listo.md)          | 3     |      2 |   2 | ✅     |
| [PT-24 · Aprobación en línea y cotización adicional](PT-24-aprobacion-en-linea.md)                | 4     |      2 |   0 | 🟨     |
| [PT-25 · Portal del cliente](PT-25-portal-del-cliente.md)                                         | 4     |      3 |   0 | 🟨     |
| [PT-26 · WhatsApp y correo](PT-26-whatsapp-y-correo.md)                                           | 4     |      4 |   0 | 🟨     |
| [PT-27 · Vehículo y cliente completos](PT-27-vehiculo-y-cliente.md)                               | 3     |      5 |   4 | 🟨     |
| [PT-28 · Cobros, adelantos y cuentas por cobrar](PT-28-cobros-adelantos-cxc-listo.md)             | 1     |      3 |   3 | ✅     |
| [PT-29 · Descuentos con autorización](PT-29-descuentos-con-autorizacion.md)                       | 5     |      2 |   0 | 🟨     |
| [PT-30 · App del mecánico](PT-30-app-del-mecanico.md)                                             | 5     |      2 |   0 | 🟨     |
| [PT-31 · Rol de almacén](PT-31-rol-de-almacen-listo.md)                                           | 5     |      1 |   1 | ✅     |
| [PT-32 · Régimen tributario en todo el ERP](PT-32-regimen-tributario-listo.md)                    | 1     |      5 |   5 | ✅     |
| [PT-33 · Contabilidad y reportes para el contador](PT-33-contabilidad.md)                         | 1     |      5 |   0 | 🟨     |
| [PT-34 · Gmail y mensajes automáticos](PT-34-gmail-y-mensajes.md) | 6 | 5 | 0 | 🟨 |
| [PT-35 · Reportes automáticos](PT-35-reportes-automaticos.md) | 6 | 5 | 0 | 🟨 |
| [PT-36 · Pendientes y avisos internos](PT-36-pendientes-y-avisos.md) | 6 | 3 | 0 | 🟨 |
| [PT-37 · Contabilidad asistida](PT-37-contabilidad-asistida.md) | 6 | 6 | 0 | 🟨 |
| [PT-38 · Comodidad del ERP](PT-38-comodidad-del-erp.md) | 6 | 3 | 0 | 🟨 |

Estados: ⬜ pendiente · 🟨 en curso · ✅ listo · ⏸ en espera de una decisión del negocio

## Cómo se trabaja una parte

1. Lee la parte completa, las de su «Depende de» y el «Contexto en el código» del PT. Comprueba en el código que siguen como se describen.
2. Revisa el SQL que ya existe: las migraciones en `supabase/migrations/` (en orden) son la base de datos completa; `supabase/aplicar-produccion-*.sql` contienen los paquetes para SQL Editor. Consulta [SQL_PENDIENTES.md](../SQL_PENDIENTES.md) para saber cuáles faltan en producción.
3. Crea la migración nueva con un número mayor que la última. Nunca modifiques una migración ya aplicada: corrige con una nueva.
4. Escribe o amplía el test en `scripts/*.test.ts` (modelo: `scripts/actas-revision.test.ts`).
5. Haz la interfaz en `src/app/(sistema)/sistema/(panel)/...` siguiendo los patrones del módulo.
6. Valida: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y la revisión manual que pide la parte.
7. Agrega la fila en `supabase/diagnostico-migraciones.sql` y genera el SQL de producción con `scripts/sql-produccion.mjs`; pruébalo sobre una base con las migraciones anteriores.
8. Marca la parte ✅, actualiza la tabla de arriba y el porcentaje en `docs/PLAN_ERP.md`, y haz **un commit por parte** en español.
9. Si con esa parte el PT queda completo, renómbralo a `-listo.md`.
10. El responsable del proyecto aplica el SQL en Supabase y publica en producción.
