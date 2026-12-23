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

- **Qué hace:** guardar con nombre los filtros y columnas de una tabla («Facturas pendientes de aceptación») y compartirlos con un rol.
- **Supabase:** migración nueva.
- **Depende de:** PT-38.1
- **Hecho cuando:** una vista guardada se abre igual en otra computadora.

### PT-38.3 ⬜ Importar desde Excel

- **Qué hace:** cargar clientes, proveedores y repuestos con una plantilla; muestra errores por fila antes de guardar y no duplica por documento o código.
- **Supabase:** migración nueva. Importación en una sola operación, con registro.
- **Depende de:** —
- **Hecho cuando:** un archivo con errores no guarda nada y uno correcto se carga completo.

## Construido el 2026-12-23

- **38.1:** tabla con filtros, columnas y exportación en Cuentas por pagar; selector de columnas en el Kardex. Cotizaciones y Actas ya tenían el suyo.

## Al terminar este PT

Cuando todas sus partes estén ✅, renombra el archivo con `-listo.md` mediante `git mv`, cambia su estado y actualiza la tabla de [README.md](README.md).
