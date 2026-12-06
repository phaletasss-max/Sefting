import { z } from "zod";
import { lineaVacia, type LineaBorrador } from "./cotizaciones.ts";
const articulo = z.object({
  id: z.string().min(1),
  nombre: z.string().trim().min(1).max(240),
  unidad: z.string().trim().min(1).max(12),
  tipo: z.enum(["almacenable", "servicio"]),
  activo: z.boolean(),
  precio_minorista: z
    .number()
    .finite()
    .nonnegative()
    .max(99999999.99)
    .nullable(),
  sku: z.string().nullable(),
});
const stock = z.object({
  producto_id: z.string(),
  almacen: z.string(),
  existencia: z.number().finite(),
  /** Con stock_disponible_erp (PT-04.3): existencia es el disponible. */
  fisico: z.number().finite().optional(),
  reservado: z.number().finite().optional(),
});
export type OpcionCatalogo = {
  id: string;
  nombre: string;
  unidad: string;
  tipo: "almacenable" | "servicio";
  sku: string | null;
  precio: number | null;
  existencias: {
    almacen: string;
    cantidad: number;
    fisico?: number;
    reservado?: number;
  }[];
};
export type ResultadoCatalogo = {
  opciones: OpcionCatalogo[];
  aviso: string;
  stockDisponible: boolean;
};
export const catalogoInicial: ResultadoCatalogo = {
  opciones: [],
  aviso: "",
  stockDisponible: false,
};
export function opcionesCatalogo(
  raw: unknown,
  existencias: unknown,
): OpcionCatalogo[] {
  const filas = z.array(articulo).safeParse(raw),
    saldos = z.array(stock).safeParse(existencias);
  if (!filas.success) return [];
  return filas.data
    .filter((x) => x.activo)
    .map((x) => ({
      id: x.id,
      nombre: x.nombre,
      unidad: x.unidad,
      tipo: x.tipo,
      sku: x.sku,
      precio: x.precio_minorista,
      existencias:
        x.tipo === "servicio"
          ? []
          : (saldos.success ? saldos.data : [])
              .filter((s) => s.producto_id === x.id)
              .map((s) => ({
                almacen: s.almacen,
                cantidad: s.existencia,
                ...(s.fisico === undefined ? {} : { fisico: s.fisico }),
                ...(s.reservado === undefined
                  ? {}
                  : { reservado: s.reservado }),
              })),
    }));
}
export function lineaCatalogo(opcion: OpcionCatalogo): LineaBorrador {
  return {
    ...lineaVacia(),
    producto_id: opcion.id,
    tipo: opcion.tipo,
    descripcion: opcion.nombre,
    unidad: opcion.unidad,
    precio: opcion.precio === null ? "" : opcion.precio.toFixed(2),
  };
}
