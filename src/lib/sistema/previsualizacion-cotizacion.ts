import { z } from "zod";

function decimal(formato: RegExp) {
  return z
    .string()
    .trim()
    .transform((valor) => valor.replace(",", "."))
    .pipe(z.string().regex(formato));
}

const monto = decimal(/^\d{1,10}(?:\.\d{1,2})?$/);
const lineaPrevisualizable = z.object({
  cantidad: decimal(/^\d{1,5}(?:\.\d{1,3})?$/).refine((valor) =>
    /[1-9]/.test(valor),
  ),
  precio: monto,
  descuento: monto,
  afectacion: z.enum(["gravado", "exonerado"]),
});

type LineaPrevisualizable = z.infer<typeof lineaPrevisualizable>;

export const lineasPrevisualizables = z
  .array(lineaPrevisualizable.nullable())
  .min(1)
  .max(100);

export function prepararLineasPrevisualizacion(
  lineas: LineaPrevisualizable[],
): (LineaPrevisualizable | null)[] {
  return lineas.map(
    (linea) => lineaPrevisualizable.safeParse(linea).data ?? null,
  );
}

const importes = z.object({
  subtotal: z.number().nonnegative(),
  igv: z.number().nonnegative(),
  total: z.number().nonnegative(),
});

export const resultadoPrevisualizacion = z.object({
  lineas: z.array(
    z.union([importes, z.object({ error: z.string() }), z.null()]),
  ),
  totales: importes.nullable(),
  error: z.string().nullable(),
});

export type PrevisualizacionCotizacion = z.infer<
  typeof resultadoPrevisualizacion
>;

export const previsualizacionNoDisponible: PrevisualizacionCotizacion = {
  lineas: [],
  totales: null,
  error: "No se pudieron consultar los importes. Vuelve a intentar.",
};
