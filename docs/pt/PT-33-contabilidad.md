# PT-33 · Contabilidad y reportes para el contador

|           |                                              |
| --------- | -------------------------------------------- |
| Estado    | 🟨 en curso (falta la revisión del contador) |
| Prioridad | Fase 1 · Pedido del negocio del 2026-12-23   |
| Zona      | Finanzas                                     |
| Partes    | 5                                            |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Registro de la sesión

- **PC:** `DESKTOP-J95EC0Q` (Windows 11), carpeta `D:Sefting`.
- **Fecha y hora:** miércoles 23 de diciembre de 2026, 15:27 (hora de Lima, UTC-5).
- **Punto de partida:** commit `553ba0c` de `main`.
- **Pedido base:** «analiza el proyecto sefting, y terminalo […] el objetivo ahora actual es hacerlo mas profesional para que haga procesos que contadores normalmente harian, automatizar reportes y asi. exportar, filtrar, columnas.»
- **Hecho con:** Claude Code.

## Contexto en el código

- Base: `supabase/migrations/20261223100000_contabilidad_base.sql`, `20261223110000_contabilidad_libros.sql`, `20261223120000_registro_ventas_notas_parciales.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/contabilidad/` (solo administración).
- Cálculo y archivos: `src/lib/sistema/contabilidad.ts`, `src/lib/sistema/tabla.ts`, `src/lib/sistema/xlsx.ts`.
- Tests: `scripts/contabilidad.test.ts`, `scripts/contabilidad-libros.test.ts`.

## Partes

### PT-33.1 🟨 Plan de cuentas, reglas y asientos manuales

Plan inicial basado en el PCGE, cuenta de cada operación, reglas por palabra para gastos e ingresos, y asientos manuales con plantillas (planilla, depreciación, provisiones, apertura) que se repiten o anulan con motivo.

- **Depende de:** PT-32, PT-07.1
- **Hecho cuando:** el contador confirma el plan de cuentas y la cuenta de cada operación.

### PT-33.2 🟨 Asientos automáticos y libros

El libro diario se arma desde ventas, cobros, adelantos, devoluciones, compras, pagos, cuentas por pagar, caja, bancos y kardex. De él salen el mayor, el balance de comprobación, el estado de resultados y la situación financiera.

- **Depende de:** PT-33.1, PT-10.3
- **Hecho cuando:** el balance de comprobación de un mes real cuadra con caja, bancos, CxC, CxP y kardex.

### PT-33.3 🟨 Control y cierre del mes

Revisión con bloqueos y avisos. El cierre guarda una copia numerada que no cambia; solo se reabre el último mes, con motivo. Si una operación cambia después del cierre, se avisa.

- **Depende de:** PT-33.2
- **Hecho cuando:** el contador cierra un mes real sin bloqueos y un cambio posterior aparece como aviso.

### PT-33.4 🟨 Paquete para el contador

Un Excel mensual con los estados, el diario y los registros de ventas y compras. Borrador en texto de los libros 5.1, 5.3 y 6.1 del PLE, solo de meses cerrados. El Registro de Ventas ahora incluye las notas de crédito parciales.

- **Depende de:** PT-33.3, PT-32.4
- **Hecho cuando:** el contador revisa el paquete de un mes y valida los archivos en el programa del PLE.

### PT-33.5 🟨 Tablas de datos

`TablaDatos` busca, filtra por columna, ordena, elige columnas (se recuerdan en el navegador), suma y exporta a Excel o CSV exactamente lo visible. Está en Contabilidad, General y declaración, y Registros. `TablaColumnas` agrega el selector de columnas a Ventas, Compras, Clientes, Existencias y Cuentas por cobrar, que conservan sus filtros y su exportación.

- **Depende de:** —
- **Hecho cuando:** administración filtra, elige columnas y exporta un listado real, y el archivo coincide con la pantalla.

## Por confirmar con el contador

1. Los códigos del plan y la cuenta de cada operación.
2. Que todas las ventas se contabilicen, tengan o no comprobante. El sistema lleva una sola contabilidad y avisa cuáles faltan emitir.
3. El costo sin IGV: el kardex guarda costos con IGV y la contabilidad los divide entre 1.18, salvo en Nuevo RUS. Una compra sin crédito fiscal deja una diferencia que aparece en «Inventario igual al kardex» y se ajusta con un asiento.
4. Que el consumo de repuestos de una orden vaya al costo al salir del almacén, aunque la venta sea de otro mes.
5. Los libros obligatorios según el régimen y el formato del PLE. El orden de los campos sigue una fuente no oficial; longitudes, codificación y nombre del archivo no se validaron en el programa de SUNAT.

## Hecho cuando

El contador cierra un mes real, revisa el paquete y valida los archivos en el PLE.
