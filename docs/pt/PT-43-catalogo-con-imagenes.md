# PT-43 · Catálogo con imágenes y promociones

| | |
|---|---|
| Estado | ⬜ pendiente |
| Prioridad | Baja: comodidad |
| Zona | Zona 2 · Inventario |
| Partes | 2 |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

Creado en la auditoría del 2026-12-24. No hay nada programado. Los nombres de tablas y funciones nuevas son una propuesta: compruébalos contra el código antes de empezar.

## Qué se encontró

- Los repuestos no tienen imagen en la base. El plan por módulo lo da como pendiente, pero ningún PT lo recogía.
- «Promociones» está declarado en `src/lib/sistema/menu.ts` sin módulo habilitado, sin tabla y sin PT.

## Partes

### PT-43.1 ⬜ Imagen del repuesto

- **Qué hace:** Guardar una foto por repuesto para reconocerlo al vender, contar o comprar.
- **Base:** Bucket privado y función que registra o retira la imagen, con el permiso `producto.gestionar`.
- **Interfaz:** Subir o tomar la foto en el repuesto; miniatura en productos, mostrador y conteo.
- **Reglas:** Reutiliza el tratamiento de las fotos de actas: tipo real del archivo, tamaño máximo, reducción y sin datos de ubicación. Reemplazar conserva el historial.
- **Test:** Archivo que no es imagen, rol sin permiso y retiro.
- **Depende de:** —
- **Hecho cuando:** el mostrador reconoce un repuesto por su foto.

### PT-43.2 ⏸ Promociones

- **Qué hace:** Aplicar un descuento con vigencia a un servicio, categoría o cliente.
- **Base:** Por definir si se confirma. Debe convivir con los topes de PT-29.
- **Interfaz:** Por definir. Mientras tanto, retirar «Promociones» de la lista del menú.
- **Reglas:** Una promoción nunca se suma a otro descuento sin autorización.
- **Test:** Vigencia, tope y venta anterior sin cambios.
- **Depende de:** PT-29 y decisión del negocio
- **Hecho cuando:** una promoción vence sola y el reporte muestra cuánto se descontó.

## Por decidir

El negocio: si usa promociones. Si no, la parte 43.2 se cierra retirando la opción.

## Al terminar este PT

Cuando todas sus partes estén ✅, renombra el archivo con `-listo.md` mediante `git mv`, cambia su estado y actualiza la tabla de [README.md](README.md).
