# PT-37 · Contabilidad asistida

|           |                         |
| --------- | ----------------------- |
| Estado    | 🟨 en curso             |
| Prioridad | Fase 6 · Automatización |
| Partes    | 6                       |

Índice y orden de trabajo: [README.md](README.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

- Base: PT-33 (asientos, libros, cierre) y PT-10.3 (cuentas bancarias y movimientos, con conciliación simple).
- Compras: `compras/` y `cxp/`. Consumo sin orden de compra: cuentas por pagar manuales (PT-08.4).
- Todo lo automático es una propuesta que una persona confirma; nada cambia un mes cerrado.

## Partes

### PT-37.1 🟨 Leer la factura del proveedor (XML)

- **Qué hace:** subir el XML de SUNAT y completar proveedor, RUC, serie, fechas, base, IGV y líneas; avisa si el comprobante ya existe o el RUC no es el de la empresa.
- **Supabase:** no necesita cambios. Solo prellena los formularios actuales.
- **Depende de:** —
- **Hecho cuando:** una compra se registra desde su XML sin volver a escribir los datos.

### PT-37.2 ⬜ Importar el extracto del banco

- **Qué hace:** subir el extracto del banco, emparejar cada línea con lo registrado y proponer lo que falta (comisiones, ITF, intereses).
- **Base (migración nueva):**
  - `extractos_bancarios_erp`: cuenta, mes, nombre y huella del archivo, saldo inicial y final, quién lo subió.
  - `extractos_lineas_erp`: fecha, descripción, operación, importe y el movimiento con el que se emparejó. Una huella por línea evita importarla dos veces; dos cargos idénticos del mismo día se distinguen por su orden.
  - `importar_extracto_erp`, `emparejar_linea_extracto_erp` y `registrar_linea_extracto_erp`. Esta última crea el ingreso o egreso con la función que ya existe, `registrar_movimiento_banco`.
- **Emparejamiento:** primero mismo número de operación e importe; luego mismo importe y hasta 3 días de diferencia. Si hay más de un candidato, elige la persona.
- **Interfaz:** Caja → Bancos → Extracto: elegir la cuenta, subir el archivo, indicar qué columna es cada dato (se recuerda por banco) y resolver tres grupos: emparejadas, por elegir y sin registrar. Al final, el saldo del banco contra el del sistema y el botón para guardar la conciliación (`registrar_conciliacion_banco`).
- **Archivos:** empezar con CSV. Para Excel hace falta un lector propio: `xlsx.ts` solo escribe. Ese lector se comparte con PT-38.3.
- **Reglas:** solo administración. Nada se registra sin confirmar. Un movimiento con fecha de un mes contable cerrado se rechaza con un mensaje claro.
- **Test:** subir dos veces el mismo archivo no agrega líneas; una línea no se empareja con dos movimientos; el saldo inicial más las líneas da el saldo final o el archivo se rechaza.
- **Depende de:** PT-10.3 y un extracto de ejemplo de cada banco, sin datos de terceros
- **Hecho cuando:** el saldo del banco y el del ERP cuadran al terminar.

### PT-37.3 ⬜ Activos fijos y depreciación

- **Qué hace:** lleva los equipos del taller con su costo y propone cada mes el asiento de depreciación.
- **Base (migración nueva):**
  - `activos_fijos_erp`: código correlativo, nombre, cuenta del activo (333 a 337 del plan), fecha de inicio de uso, costo, valor residual, tasa anual, depreciación acumulada antes de usar el sistema y, si corresponde, la compra de origen. La baja lleva fecha y motivo.
  - `depreciaciones_activo_erp`: una por activo y mes, enlazada a su asiento.
  - `cuadro_activos_erp(periodo)` y `registrar_depreciacion_erp(periodo)`, que crea un solo asiento de tipo `depreciacion` con las cuentas 681 y 395.
- **Cálculo:** línea recta por meses, en la base. El último mes toma lo que queda, para no pasar del costo menos el valor residual.
- **Interfaz:** Contabilidad → Activos: lista, alta, baja y cuadro del mes con total y exportación. El asiento del mes se confirma con un botón.
- **Reglas:** la tasa se escribe con su fuente y la confirma el contador; el sistema no la propone. Con asientos registrados no se cambian costo, tasa ni fecha: se da de baja y se registra otro. Anular el asiento libera el mes. El asiento de venta o baja lo hace el contador a mano.
- **Test:** la suma de los meses da el valor depreciable exacto; un mes no se registra dos veces; un mes cerrado se rechaza; un activo dado de baja deja de depreciarse; el asiento coincide con el cuadro.
- **Decide el contador:** tasas, mes desde el que se deprecia y monto mínimo para tratar una compra como activo.
- **Depende de:** PT-33, PT-37.4
- **Hecho cuando:** el asiento del mes coincide con el cuadro de activos.

### PT-37.4 ⬜ Asientos que se repiten

- **Qué hace:** guarda un asiento como mensual (alquiler, seguros, planilla fija) y lo propone cada mes, para confirmarlo con un clic.
- **Base (migración nueva):**
  - `asientos_recurrentes_erp` y sus líneas: nombre, tipo, glosa, día del mes, desde, hasta (opcional) y si está activo.
  - `asientos_recurrentes_registros_erp`: único por recurrente y mes, con su asiento o con el motivo por el que se omitió.
  - `asientos_por_registrar_erp(periodo)`, `registrar_recurrente_erp` y `omitir_recurrente_erp`. El asiento lo crea `registrar_asiento_manual_erp`, con sus mismas validaciones.
- **Interfaz:** en Contabilidad → Asientos, «Repetir cada mes» desde un asiento existente y la sección «Por registrar este mes». Los importes se pueden cambiar antes de confirmar, sin tocar la plantilla.
- **Avisos:** los no registrados salen en «Por hacer» y como aviso (no como bloqueo) al cerrar el mes.
- **Reglas:** solo administración. Nunca se registra solo. El día 31 pasa al último día del mes. Anular el asiento vuelve a proponerlo.
- **Test:** debe igual a haber; un mes no se registra dos veces; fuera de «desde» y «hasta» no se propone; un mes cerrado se rechaza.
- **Depende de:** PT-33
- **Hecho cuando:** los asientos fijos del mes se registran sin escribirlos.

### PT-37.5 🟨 Flujo de caja proyectado

- **Qué hace:** saldo actual más cobros y pagos por vencer en 30, 60 y 90 días, en pantalla y Excel. Separa lo vencido.
- **Supabase:** no necesita cambios.
- **Depende de:** —
- **Hecho cuando:** los totales coinciden con CxC, CxP y saldos de caja y bancos.

### PT-37.6 ⬜ Comparar con SIRE

- **Qué hace:** sube la propuesta de SUNAT de ventas y compras y muestra qué falta, qué sobra y qué importe difiere.
- **Supabase:** no necesita cambios. Compara en pantalla contra `registro_ventas_erp` y `registro_compras_erp`; el archivo no se guarda.
- **Cómo compara:** por tipo, serie y número, y en compras también por el RUC del proveedor. Primero normaliza los ceros a la izquierda del número.
- **Interfaz:** Reportes → Registros → Comparar con SUNAT: elegir mes y registro, subir el archivo y ver cuatro grupos: iguales, solo en SUNAT, solo en el ERP y con importe distinto. Cada fila del ERP abre su documento. Se exporta a Excel con `TablaDatos`.
- **Archivos nuevos:** `src/lib/sistema/sire.ts` (lectura y comparación, sin dependencias de Next) y su test.
- **Reglas:** si el archivo no tiene las columnas esperadas o es de otro mes u otro RUC, se rechaza y dice por qué. Límite de tamaño y de filas. No envía nada a SUNAT ni cambia registros.
- **Test:** con un archivo ficticio del mismo formato: cada grupo, las notas de crédito en negativo, los repetidos y el archivo de otro mes.
- **Bloqueo:** falta un archivo real del contador. No se programa con un formato supuesto.
- **Depende de:** PT-32.4 y ese archivo
- **Hecho cuando:** las diferencias de un mes real se explican una por una.

## Construido el 2026-12-23

- **37.1:** `/sistema/cxp/xml` (`src/lib/sistema/factura-xml.ts`), sin SQL. Lee facturas UBL 2.1, bloquea las repetidas, las de otra moneda y las de otro RUC, y completa la cuenta por pagar. Falta que llene sola las líneas de una orden de compra: por ahora abre la orden con el proveedor elegido. Falta probarlo con XML reales de proveedores.
- **Falta en código (37.1):** pasar las líneas del XML a la orden de compra, eligiendo a qué repuesto corresponde cada una.
- **37.5:** `/sistema/reportes/flujo` (`flujo-caja.ts`), sin SQL. Lo vencido por pagar se descuenta ya; lo atrasado por cobrar se muestra aparte y no se suma.

## Al terminar este PT

Cuando todas sus partes estén ✅, renombra el archivo con `-listo.md` mediante `git mv`, cambia su estado y actualiza la tabla de [README.md](README.md).
