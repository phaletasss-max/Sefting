import { z } from "zod";

const maximo = 99999999999999;
export const cabeceraCompra = z.object({
  id: z.uuid(),
  numero: z.number().int().positive(),
  proveedor_nombre: z.string().min(1),
  total: z.number().positive(),
  creada_en: z.string().refine((v) => Number.isFinite(Date.parse(v))),
  recibida_en: z
    .string()
    .refine((v) => Number.isFinite(Date.parse(v)))
    .nullable(),
  anulada: z
    .string()
    .refine((v) => Number.isFinite(Date.parse(v)))
    .nullable(),
  motivo_anulacion: z.string().nullable(),
  referencia_proveedor: z.string().nullable(),
  vence: z.string().nullable(),
});
export const lineaCompra = z.object({
  id: z.uuid(),
  producto_nombre: z.string().min(1),
  almacen: z.string().min(1),
  cantidad: z.number().positive().max(99999.999),
  costo_unitario: z.number().positive().max(99999999.99),
  subtotal: z.number().positive(),
});
export type CabeceraCompra = z.infer<typeof cabeceraCompra>;
export type LineaCompra = z.infer<typeof lineaCompra>;
export function centimosCompra(s: string) {
  if (!/^\d{1,12}(?:[.,]\d{1,2})?$/.test(s)) return null;
  const [a, b = ""] = s.replace(",", ".").split(".");
  const n = Number(a) * 100 + Number(b.padEnd(2, "0"));
  return Number.isSafeInteger(n) && n >= 0 && n <= maximo ? n : null;
}
export function evaluarTopeCompra(
  total: number,
  tope: string,
  rol: "admin" | "vendedor",
) {
  const limite = centimosCompra(tope);
  if (
    limite === null ||
    !Number.isSafeInteger(total) ||
    total <= 0 ||
    total > maximo
  )
    return null;
  return {
    requiereAdmin: total > limite,
    puedeAprobar: rol === "admin" || total <= limite,
  };
}
export function validarDocumentoCompra(
  c: CabeceraCompra,
  lineas: LineaCompra[],
) {
  if (
    !cabeceraCompra.safeParse(c).success ||
    !z.array(lineaCompra).min(1).max(20).safeParse(lineas).success
  )
    return false;
  const total = Math.round(c.total * 100),
    ids = new Set(lineas.map((l) => l.id));
  if (
    ids.size !== lineas.length ||
    !Number.isSafeInteger(total) ||
    total > maximo
  )
    return false;
  let suma = 0n;
  for (const l of lineas) {
    const cantidad = BigInt(Math.round(l.cantidad * 1000)),
      costo = BigInt(Math.round(l.costo_unitario * 100));
    const calculado = (cantidad * costo + 500n) / 1000n;
    if (calculado !== BigInt(Math.round(l.subtotal * 100))) return false;
    suma += calculado;
  }
  return suma === BigInt(total);
}
