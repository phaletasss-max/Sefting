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
export const lecturaIdempotente = lecturaConteo.safeExtend({
  solicitud: z.uuid(),
});
export type LecturaPendiente = z.infer<typeof lecturaIdempotente>;

export function parametrosLecturaIdempotente(d: LecturaPendiente) {
  return { ...parametrosLectura(d), p_solicitud: d.solicitud };
}

export function mismaLectura(
  a: z.infer<typeof lecturaConteo>,
  b: z.infer<typeof lecturaConteo>,
) {
  return (
    a.id === b.id &&
    a.codigo === b.codigo &&
    a.cantidad === b.cantidad &&
    a.modo === b.modo
  );
}

export const respuestaLectura = z.object({
  producto_id: z.string().min(1),
  nombre: z.string().min(1),
  contado: z
    .union([z.number(), z.string().regex(/^\d+(?:\.\d+)?$/)])
    .transform(Number)
    .pipe(z.number().finite().nonnegative()),
});
/** Una respuesta incierta nunca autoriza generar otra solicitud. */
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
        "No se confirmó la lectura. Reintenta con la misma solicitud o verifica el conteo antes de registrar otra.",
    };
  }
  const r = respuestaLectura.safeParse(data);
  if (!r.success)
    return {
      tipo: "incierta" as const,
      mensaje:
        "La respuesta no permite confirmar la cantidad. Recupera la misma solicitud antes de registrar otra.",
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
