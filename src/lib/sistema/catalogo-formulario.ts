import { z } from "zod";

const texto = z.string().trim();
const importe = texto
  .regex(/^(?:\d{1,8}(?:\.\d{1,2})?)?$/)
  .transform((valor) => (valor ? Number(valor) : null));

export const articulo = z
  .object({
    id: texto.min(1).max(250),
    nuevo: z.enum(["si", "no"]),
    tipo: z.enum(["almacenable", "servicio"]),
    nombre: texto.min(2).max(120),
    categoria: texto.max(60),
    marca: texto.max(60).default(""),
    descripcion: texto.max(500),
    unidad: texto.max(12),
    sku: texto.regex(/^[A-Za-z0-9._-]{0,40}$/),
    codigo_barras: texto.regex(/^[0-9A-Za-z-]{0,40}$/).default(""),
    costo: importe,
    precio: importe,
    activo: z.enum(["si", "no"]),
  })
  .superRefine((d, ctx) => {
    if (
      d.tipo === "servicio" &&
      d.nuevo === "si" &&
      (d.marca || d.codigo_barras)
    )
      ctx.addIssue({
        code: "custom",
        message: "Un servicio nuevo no utiliza marca ni código de barras.",
        path: ["tipo"],
      });
    if (
      d.nuevo === "si" &&
      !/^prd-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
        d.id,
      )
    )
      ctx.addIssue({
        code: "custom",
        message: "Identificador de alta inválido.",
        path: ["id"],
      });
  });

export function parametrosArticulo(d: z.infer<typeof articulo>) {
  return {
    p_id: d.id,
    p_tipo: d.tipo,
    p_nombre: d.nombre,
    p_categoria: d.categoria,
    p_marca: d.marca,
    p_descripcion: d.descripcion,
    p_unidad: d.unidad,
    p_sku: d.sku,
    p_codigo_barras: d.codigo_barras,
    p_costo: d.costo,
    p_precio: d.precio,
    p_activo: d.activo === "si",
  };
}
