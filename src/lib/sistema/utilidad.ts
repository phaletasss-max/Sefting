import { z } from "zod";
import type { Hoja } from "./xlsx.ts";

const mes = z.object({
  mes: z.string(),
  ventas_netas: z.coerce.number(),
  costo_ventas: z.coerce.number(),
  utilidad_bruta: z.coerce.number(),
  margen: z.coerce.number().nullable(),
  lineas_sin_costo: z.coerce.number(),
});
export const utilidadBruta = z.object({
  vista: z.enum(["demo", "ruc"]),
  anio: z.coerce.number().int(),
  meses: z.array(mes),
});
export type UtilidadBruta = z.infer<typeof utilidadBruta>;

/** Hoja de Excel con la utilidad bruta por mes (ventas netas − costo de ventas). */
export function hojaUtilidad(datos: UtilidadBruta): Hoja {
  return {
    nombre: "Utilidad bruta",
    anchos: [10, 16, 16, 16, 10],
    filas: [
      ["Mes", "Ventas netas", "Costo de ventas", "Utilidad bruta", "Margen %"],
      ...datos.meses.map((m) => [
        m.mes,
        m.ventas_netas,
        m.costo_ventas,
        m.utilidad_bruta,
        m.margen,
      ]),
      [
        "Total",
        datos.meses.reduce((t, m) => t + m.ventas_netas, 0),
        datos.meses.reduce((t, m) => t + m.costo_ventas, 0),
        datos.meses.reduce((t, m) => t + m.utilidad_bruta, 0),
        null,
      ],
    ],
  };
}
