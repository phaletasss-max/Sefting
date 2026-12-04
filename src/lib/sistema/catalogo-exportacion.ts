import { z } from "zod";
import type { Hoja } from "./xlsx.ts";
export const filaCatalogo = z.object({
  id: z.string().min(1),
  nombre: z.string(),
  categoria: z.string(),
  marca: z.string(),
  descripcion: z.string(),
  unidad: z.string(),
  tipo: z.enum(["almacenable", "servicio"]),
  activo: z.boolean(),
  costo: z.coerce.number().finite().nonnegative().nullable(),
  precio_minorista: z.coerce.number().finite().nonnegative().nullable(),
  sku: z.string().nullable(),
  codigo_barras: z.string().nullable(),
  total: z.coerce.number().int().nonnegative(),
});
export type FilaCatalogo = z.infer<typeof filaCatalogo>;
export function hojaCatalogo(
  filas: FilaCatalogo[],
  tipo: "almacenable" | "servicio",
  admin: boolean,
): Hoja {
  const cab = [
    "ID",
    "Nombre",
    "Categoría",
    "Marca",
    "Unidad",
    "SKU",
    "Código de barras",
    "Estado",
    "Precio de venta PEN",
    ...(admin ? ["Costo PEN"] : []),
    "Descripción",
  ];
  return {
    nombre: tipo === "servicio" ? "Servicios" : "Productos",
    filas: [
      cab,
      ...filas.map((f) => [
        f.id,
        f.nombre,
        f.categoria,
        f.marca,
        f.unidad,
        f.sku,
        f.codigo_barras,
        f.activo ? "Activo" : "Inactivo",
        f.precio_minorista,
        ...(admin ? [f.costo] : []),
        f.descripcion,
      ]),
    ],
    anchos: [28, 42, 24, 20, 12, 20, 24, 14, 20, ...(admin ? [18] : []), 50],
  };
}
export function loteCatalogo(
  raw: unknown,
  tipo: "almacenable" | "servicio",
  esperado: number | null,
  previos: Set<string>,
  limite: number,
) {
  const p = z.array(filaCatalogo).safeParse(raw);
  if (!p.success || p.data.length > limite) return null;
  const total = p.data[0]?.total ?? esperado ?? 0;
  if (
    (esperado !== null && total !== esperado) ||
    p.data.some((f) => f.total !== total || f.tipo !== tipo) ||
    previos.size + p.data.length > total
  )
    return null;
  const ids = new Set(p.data.map((f) => f.id));
  if (ids.size !== p.data.length || [...ids].some((id) => previos.has(id)))
    return null;
  return { filas: p.data, total };
}
