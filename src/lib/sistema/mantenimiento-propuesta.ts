import { z } from "zod";

/** Siguiente mantenimiento propuesto al entregar (PT-17.1). */
export type PropuestaMantenimiento = {
  detalle: string;
  intervalo_km: number | null;
  meses: number | null;
  proximo_km: number | null;
  proxima_fecha: string | null;
};

const entero = z
  .string()
  .trim()
  .regex(/^\d{0,7}$/, { error: "Usa un número entero." })
  .transform((v) => (v ? Number(v) : null));

/** Campos «mant_*» del acta de salida; null si no se programa. */
export const siguienteMantenimiento = z
  .object({
    mant_programar: z.string().optional(),
    mant_detalle: z.string().trim().max(1000).default(""),
    mant_km: entero.default(null),
    mant_fecha: z
      .string()
      .trim()
      .transform((v) => v || null)
      .pipe(z.iso.date().nullable())
      .default(null),
  })
  .transform((d) =>
    d.mant_programar === "si"
      ? {
          detalle: d.mant_detalle,
          proximo_km: d.mant_km,
          proxima_fecha: d.mant_fecha,
        }
      : null,
  );

export const intervaloMantenimiento = z.object({
  id: z
    .string()
    .trim()
    .transform((v) => v || null)
    .pipe(z.uuid().nullable()),
  servicio: z
    .string()
    .trim()
    .min(2, { error: "Escribe el nombre del servicio." })
    .max(80),
  palabra_clave: z
    .string()
    .trim()
    .min(3, { error: "La palabra clave debe tener al menos 3 letras." })
    .max(40),
  km: entero,
  meses: entero,
  activo: z.string().optional(),
});
