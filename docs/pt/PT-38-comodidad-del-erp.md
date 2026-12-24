# PT-38 · Comodidad del ERP

|           |                         |
| --------- | ----------------------- |
| Estado    | 🟨 en curso             |
| Prioridad | Fase 6 · Automatización |
| Partes    | 3                       |

Índice y orden de trabajo: [README.md](README.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

- `TablaDatos` y `TablaColumnas` (PT-33.5) ya dan filtros, columnas y exportación en Contabilidad, Declaración, Registros y cinco listados.

## Partes

### PT-38.1 🟨 Mismas tablas en todo el sistema

- **Qué hace:** selector de columnas en cuentas por pagar, cotizaciones, kardex, servicios y actas.
- **Supabase:** no necesita cambios.
- **Depende de:** PT-33.5
- **Hecho cuando:** todos los listados principales se comportan igual.

### PT-38.2 ⬜ Vistas guardadas

- **Qué hace:** guarda con nombre los filtros, el orden y las columnas de una tabla («Facturas pendientes de aceptación») y los comparte con un rol.
- **Base (migración nueva):** `vistas_guardadas_erp`: dueño, tabla, nombre, definición en JSON (hasta 8 KB), rol con el que se comparte y fecha de retiro. Funciones `guardar_vista_erp`, `retirar_vista_erp` y `vistas_de_tabla_erp`.
- **Interfaz:** menú «Vistas» junto a «Columnas»: abrir, guardar, reemplazar, retirar y volver a la original.
- **Dos tipos de tabla:** `TablaDatos` guarda su estado interno. Los listados con `TablaColumnas` filtran en el servidor: ahí la vista guarda los parámetros de la dirección y solo los que la pantalla reconoce.
- **Reglas:** cada persona administra las suyas y solo administración comparte. Una vista no da permisos: los datos siguen pasando por los accesos de siempre. Una columna que ya no existe se ignora. Hasta 20 vistas por persona y tabla.
- **Test:** otro usuario no ve una vista privada; el rol correcto ve la compartida; una definición inválida o demasiado grande se rechaza; retirar no borra la fila.
- **Depende de:** PT-38.1
- **Hecho cuando:** una vista guardada se abre igual en otra computadora.

### PT-38.3 ⬜ Importar desde Excel

- **Qué hace:** carga clientes, proveedores y repuestos desde una plantilla. Muestra los errores por fila antes de guardar.
- **Base (migración nueva):** `importaciones_erp` (tipo, archivo, huella, cantidad, quién y cuándo) e `importar_registros_erp(id, tipo, filas)`, que valida todo otra vez y guarda en una sola operación. Usa las mismas reglas de `crear_cliente_erp`, `crear_proveedor_erp` y `guardar_producto_erp`.
- **Interfaz:** «Importar» en Clientes, Compras y Productos, en tres pasos: descargar la plantilla, subir el archivo y revisar, confirmar. La revisión separa nuevos, ya existentes y con error, y dice qué corregir.
- **Archivos:** Excel y CSV, hasta 1000 filas y 2 MB. El lector de Excel (`leer-xlsx.ts`) es nuevo y se comparte con PT-37.2. Lee valores, nunca fórmulas, y pone un límite al tamaño descomprimido.
- **Reglas:**
  - No duplica: cliente por documento, proveedor por RUC y repuesto por SKU o código de barras, también dentro del mismo archivo.
  - Los existentes se muestran y no se modifican.
  - El stock no se importa: entra por saldo inicial o ajuste, para no saltarse el kardex.
  - Los ceros iniciales de documentos y códigos se conservan.
- **Permisos:** clientes, administración y ventas; proveedores y repuestos, quien ya puede crearlos según la matriz.
- **Test:** una fila mala no deja guardar ninguna; repetir la misma solicitud no duplica; 1000 filas entran completas; un rol sin permiso recibe «Acceso denegado».
- **Depende de:** —
- **Hecho cuando:** un archivo con errores no guarda nada y uno correcto se carga completo.

## Construido el 2026-12-23

- **38.1:** tabla con filtros, columnas y exportación en Cuentas por pagar; selector de columnas en el Kardex. Cotizaciones y Actas ya tenían el suyo.
- **38.1, completada en código el 2026-12-24:** «Ver como tabla» en Servicios y en Repuestos, con filtros por columna, columnas a elegir y exportación de lo visible. La lista de siempre queda para editar. Test: `scripts/catalogo-completo.test.ts`. Falta la revisión en navegador.

## Al terminar este PT

Cuando todas sus partes estén ✅, renombra el archivo con `-listo.md` mediante `git mv`, cambia su estado y actualiza la tabla de [README.md](README.md).
