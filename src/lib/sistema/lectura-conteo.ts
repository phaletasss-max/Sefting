import { z } from "zod";

export const lecturaConteo = z
  .object({
    id: z.uuid(),
    codigo: z
      .string()
      .trim()
      .min(1)
      .max(250)
      .refine((s) => !/[\x00-\x1f\x7f]/.test(s)),
    cantidad: z
      .string()
      .trim()
      .regex(/^\d{1,10}(\.\d{1,4})?$/)
      .refine((s) => Number(s) <= 9999999999),
    modo: z.enum(["sumar", "reemplazar"]),
  })
  .refine((d) => d.modo === "reemplazar" || Number(d.cantidad) > 0, {
    message: "Para sumar, la cantidad debe ser mayor que cero.",
  });
export function parametrosLectura(d: z.infer<typeof lecturaConteo>) {
  return {
    p_conteo: d.id,
    p_codigo: d.codigo,
    p_cantidad: d.cantidad,
    p_sumar: d.modo === "sumar",
  };
}
export const respuestaLectura = z.object({
  producto_id: z.string().min(1),
  nombre: z.string().min(1),
  contado: z
    .union([z.number(), z.string().regex(/^\d+(?:\.\d+)?$/)])
    .transform(Number)
    .pipe(z.number().finite().nonnegative()),
});
/** No reintentar automáticamente: el RPC acumulativo no tiene clave idempotente. */
export function resultadoLectura(
  error: { code?: string; message: string } | null,
  data: unknown,
) {
  if (error) {
    if (error.code === "22023" || error.code === "42501")
      return { tipo: "rechazada" as const, mensaje: error.message };
    return {
      tipo: "incierta" as const,
      mensaje:
        "No se confirmó la lectura. Actualiza el conteo y verifica la cantidad antes de volver a escanear; repetir podría sumar dos veces.",
    };
  }
  const r = respuestaLectura.safeParse(data);
  if (!r.success)
    return {
      tipo: "incierta" as const,
      mensaje:
        "La respuesta no permite confirmar la cantidad. Actualiza el conteo antes de repetir la lectura.",
    };
  return {
    tipo: "confirmada" as const,
    producto: r.data.producto_id,
    mensaje:
      r.data.nombre +
      ": " +
      new Intl.NumberFormat("es-PE", { maximumFractionDigits: 4 }).format(
        r.data.contado,
      ) +
      " contados.",
  };
}
