import { z } from "zod";

const texto = z.string().trim();
const importe = texto
  .regex(/^(?:\d{1,8}(?:\.\d{1,2})?)?$/)
  .transform((valor) => (valor ? Number(valor) : null));
const cantidad = texto
  .transform((valor) => valor.replace(",", "."))
  .pipe(z.string().regex(/^(?:\d{1,10}(?:\.\d{1,4})?)?$/))
  .transform((valor) => (valor ? Number(valor) : null));

/** Unidades de medida SUNAT (catálogo 03) que admite el maestro. */
export const unidadesSunat: Record<string, string> = {
  NIU: "Unidad (NIU)",
  ZZ: "Servicio (ZZ)",
  GLL: "Galón (GLL)",
  LTR: "Litro (LTR)",
  MLT: "Mililitro (MLT)",
  KGM: "Kilogramo (KGM)",
  GRM: "Gramo (GRM)",
  MTR: "Metro (MTR)",
  CMT: "Centímetro (CMT)",
  MTK: "Metro cuadrado (MTK)",
  MTQ: "Metro cúbico (MTQ)",
  BX: "Caja (BX)",
  PK: "Paquete (PK)",
  SET: "Juego (SET)",
  KT: "Kit (KT)",
  PR: "Par (PR)",
  DZN: "Docena (DZN)",
};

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
    unidad_sunat: texto.default(""),
    stock_minimo: cantidad.default(null),
    stock_maximo: cantidad.default(null),
    ubicacion: texto.max(60).default(""),
    permite_negativo: z.enum(["si", "no"]).default("no"),
  })
  .superRefine((d, ctx) => {
    if (d.unidad_sunat && !(d.unidad_sunat in unidadesSunat))
      ctx.addIssue({
        code: "custom",
        message: "Elige una unidad SUNAT del catálogo.",
        path: ["unidad_sunat"],
      });
    if (
      d.stock_minimo !== null &&
      d.stock_maximo !== null &&
      d.stock_minimo > d.stock_maximo
    )
      ctx.addIssue({
        code: "custom",
        message: "El stock mínimo no puede ser mayor que el máximo.",
        path: ["stock_minimo"],
      });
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
    p_unidad_sunat: d.unidad_sunat || (d.tipo === "servicio" ? "ZZ" : "NIU"),
    p_stock_minimo: d.tipo === "servicio" ? null : d.stock_minimo,
    p_stock_maximo: d.tipo === "servicio" ? null : d.stock_maximo,
    p_ubicacion: d.tipo === "servicio" ? "" : d.ubicacion,
    p_permite_negativo: d.tipo !== "servicio" && d.permite_negativo === "si",
  };
}
