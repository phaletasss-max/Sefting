# PT-35 · Reportes automáticos

|           |                         |
| --------- | ----------------------- |
| Estado    | ⬜ pendiente            |
| Prioridad | Fase 6 · Automatización |
| Partes    | 5                       |

Índice y orden de trabajo: [README.md](README.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

- Ya existen, cada uno en su pantalla: gerencia (ventas, inventario, mecánicos), registros de ventas y compras, inventario 12.1/13.1, CxC, CxP, dashboard y el paquete contable (PT-33.4). Excel: `src/lib/sistema/xlsx.ts` y `exportar.ts`.
- Tareas diarias: `vercel.json` y `src/app/api/cron/*`, protegidas con `CRON_SECRET`. El plan gratuito de Vercel permite una ejecución al día por tarea, con hasta 59 minutos de diferencia ([fuente](https://vercel.com/docs/cron-jobs/usage-and-pricing)).
- Las funciones de reporte exigen un usuario con sesión. Una tarea programada no la tiene: necesita funciones `_servicio` propias, sin abrir las actuales.
- Los reportes programados van solo a personal activo o al contador registrado, nunca a una dirección escrita al momento.

## Partes

### PT-35.1 ⬜ Centro de reportes

- **Qué hace:** una pantalla con todos los reportes agrupados (ventas, taller, inventario, finanzas, contabilidad), un solo selector de mes y descarga directa.
- **Supabase:** no necesita cambios.
- **Depende de:** —
- **Hecho cuando:** gerencia descarga cualquier reporte del mes desde un solo lugar.

### PT-35.2 ⬜ Comparativo mensual

- **Qué hace:** ventas, costo, gastos y utilidad de los últimos 12 meses, con variación contra el mes y el año anterior, en pantalla y Excel. Usa `estados_financieros_erp` mes a mes.
- **Supabase:** no necesita cambios.
- **Depende de:** PT-33 aplicado en Supabase
- **Hecho cuando:** los totales coinciden con Estados financieros.

### PT-35.3 ⬜ Programar reportes

- **Qué hace:** elegir reporte, frecuencia (diaria, semanal, mensual), formato y destinatarios; pausar y ver el historial.
- **Supabase:** migración nueva. `reportes_programados` y `reportes_enviados`.
- **Depende de:** PT-35.1, PT-34.3
- **Hecho cuando:** una programación creada en pantalla muestra su próxima fecha.

### PT-35.4 ⬜ Generar y enviar solos

- **Qué hace:** la tarea diaria genera los reportes que tocan y los envía por Gmail. Si falla, lo muestra y lo reintenta al día siguiente sin duplicar.
- **Supabase:** migración nueva. Funciones de lectura para la tarea y reserva por periodo.
- **Depende de:** PT-35.3, `CRON_SECRET` en Vercel
- **Hecho cuando:** el reporte del mes llega sin que nadie entre al sistema.

### PT-35.5 ⬜ Paquete del contador al cerrar

- **Qué hace:** al cerrar el mes en Contabilidad se prepara el Excel y se envía al contador registrado.
- **Supabase:** migración nueva.
- **Depende de:** PT-35.4, PT-33.3
- **Hecho cuando:** cerrar un mes envía un paquete, una sola vez.

## Al terminar este PT

Cuando todas sus partes estén ✅, renombra el archivo con `-listo.md` mediante `git mv`, cambia su estado y actualiza la tabla de [README.md](README.md).
