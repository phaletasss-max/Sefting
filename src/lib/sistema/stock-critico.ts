import { z } from "zod";

export const filaStockCritico = z.object({
  producto_id: z.string(),
  nombre: z.string(),
  unidad: z.string(),
  ubicacion: z.string().nullable(),
  disponible: z.coerce.number(),
  stock_minimo: z.coerce.number(),
  stock_maximo: z.coerce.number().nullable(),
  sugerido: z.coerce.number(),
  almacen: z.string().nullable(),
  costo_referencia: z.coerce.number().nullable(),
});
export type FilaStockCritico = z.infer<typeof filaStockCritico>;

/** Valida la respuesta de stock_critico_erp; null si no tiene la forma esperada. */
export function leerStockCritico(datos: unknown): FilaStockCritico[] | null {
  const r = z.array(filaStockCritico).safeParse(datos);
  return r.success ? r.data : null;
}

/**
 * Líneas para precargar una orden de compra con las sugerencias (hasta 20, como admite la orden).
 * La cantidad se redondea hacia arriba a 3 decimales y el costo de referencia a 2.
 */
export function lineasSugeridas(filas: FilaStockCritico[]) {
  return filas
    .filter((f) => f.sugerido > 0 && f.almacen)
    .slice(0, 20)
    .map((f) => ({
      producto_id: f.producto_id,
      nombre: f.nombre,
      unidad: f.unidad,
      almacen: f.almacen as string,
      cantidad: String(Math.ceil(f.sugerido * 1000) / 1000),
      costo:
        f.costo_referencia && f.costo_referencia > 0
          ? f.costo_referencia.toFixed(2)
          : "",
    }));
}
