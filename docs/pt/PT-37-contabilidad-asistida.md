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

- **Qué hace:** subir el CSV o Excel del banco, emparejar por fecha, importe y número de operación, y proponer lo que falta (comisiones, ITF, intereses). No importa dos veces la misma línea.
- **Supabase:** migración nueva.
- **Depende de:** un extracto de ejemplo de cada banco
- **Hecho cuando:** el saldo del banco y el del ERP cuadran al terminar.

### PT-37.3 ⬜ Activos fijos y depreciación

- **Qué hace:** registro de equipos con costo, fecha y tasa; propone cada mes el asiento de depreciación. Las tasas las confirma el contador.
- **Supabase:** migración nueva.
- **Depende de:** PT-33
- **Hecho cuando:** el asiento del mes coincide con el cuadro de activos.

### PT-37.4 ⬜ Asientos que se repiten

- **Qué hace:** guardar un asiento como mensual (alquiler, planilla, seguros) y proponerlo al abrir el mes, para confirmar con un clic.
- **Supabase:** migración nueva.
- **Depende de:** PT-33
- **Hecho cuando:** los asientos fijos del mes se registran sin escribirlos.

### PT-37.5 🟨 Flujo de caja proyectado

- **Qué hace:** saldo actual más cobros y pagos por vencer en 30, 60 y 90 días, en pantalla y Excel. Separa lo vencido.
- **Supabase:** no necesita cambios.
- **Depende de:** —
- **Hecho cuando:** los totales coinciden con CxC, CxP y saldos de caja y bancos.

### PT-37.6 ⬜ Comparar con SIRE

- **Qué hace:** subir la propuesta de SUNAT de ventas y compras y mostrar qué falta, qué sobra y qué importe difiere.
- **Supabase:** no necesita cambios. Compara archivos en pantalla.
- **Depende de:** un archivo real del contador para confirmar el formato
- **Hecho cuando:** las diferencias de un mes real se explican una por una.

## Construido el 2026-12-23

- **37.1:** `/sistema/cxp/xml` (`src/lib/sistema/factura-xml.ts`), sin SQL. Lee facturas UBL 2.1, bloquea las repetidas, las de otra moneda y las de otro RUC, y completa la cuenta por pagar. Falta que llene sola las líneas de una orden de compra: por ahora abre la orden con el proveedor elegido. Falta probarlo con XML reales de proveedores.
- **37.5:** `/sistema/reportes/flujo` (`flujo-caja.ts`), sin SQL. Lo vencido por pagar se descuenta ya; lo atrasado por cobrar se muestra aparte y no se suma.

## Al terminar este PT

Cuando todas sus partes estén ✅, renombra el archivo con `-listo.md` mediante `git mv`, cambia su estado y actualiza la tabla de [README.md](README.md).
