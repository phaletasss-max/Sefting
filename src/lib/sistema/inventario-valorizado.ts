import { z } from "zod";
import type { Hoja } from "./xlsx.ts";

export const filaInventario = z.object({
  producto_id: z.string(),
  nombre: z.string(),
  unidad: z.string(),
  unidad_sunat: z.string().nullable(),
  almacen: z.string(),
  cantidad: z.coerce.number(),
  costo_promedio: z.coerce.number(),
  valor: z.coerce.number(),
});
export type FilaInventario = z.infer<typeof filaInventario>;

export function leerInventario(datos: unknown): FilaInventario[] | null {
  const r = z.array(filaInventario).safeParse(datos);
  return r.success ? r.data : null;
}

/** Suma el valor en céntimos para no acumular errores de coma flotante. */
export const totalInventario = (filas: FilaInventario[]) =>
  filas.reduce((t, f) => t + Math.round(f.valor * 100), 0) / 100;

/** Hoja de Excel del inventario valorizado a una fecha. */
export function hojaInventario(filas: FilaInventario[], fecha: string): Hoja {
  return {
    nombre: "Inventario valorizado",
    anchos: [16, 36, 10, 12, 12, 14, 14],
    filas: [
      [
        "Código",
        "Repuesto",
        "Unidad",
        "Almacén",
        "Cantidad",
        "Costo promedio",
        "Valor",
      ],
      ...filas.map((f) => [
        f.producto_id,
        f.nombre,
        f.unidad_sunat ?? f.unidad,
        f.almacen,
        f.cantidad,
        f.costo_promedio,
        f.valor,
      ]),
      ["", `Total al ${fecha}`, null, null, null, null, totalInventario(filas)],
    ],
  };
}
