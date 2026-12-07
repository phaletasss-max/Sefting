import { z } from "zod";

// Comparación de cantidades, no autorización comercial ni cálculo fiscal.
const cantidad = z
  .union([z.number(), z.string().regex(/^\d+(?:\.\d{1,3})?$/)])
  .transform(Number)
  .pipe(z.number().finite().nonnegative().max(99999999))
  .refine((n) => Math.abs(n * 1000 - Math.round(n * 1000)) < 0.0001);
const linea = z.object({
  id: z.uuid(),
  producto_id: z.string().nullable(),
  tipo: z.enum(["almacenable", "servicio"]).nullable(),
  descripcion: z.string(),
  unidad: z.string().min(1),
  cantidad: cantidad.refine((n) => n > 0),
});
const consumo = z
  .object({
    id: z.uuid(),
    producto_id: z.string().min(1),
    nombre: z.string(),
    unidad: z.string().min(1),
    cantidad: cantidad.refine((n) => n > 0),
    devuelta: cantidad,
  })
  .refine((c) => c.devuelta <= c.cantidad);
const cotizacion = z.object({
  id: z.uuid(),
  estado: z.enum(["aprobada", "convertida"]),
  lineas: z.array(linea).min(1).max(100),
});
const datosConsumo = z.object({ consumos: z.array(consumo).max(5000) });
const mil = (n: number) => Math.round(n * 1000);
type Fila = {
  producto: string;
  nombre: string;
  unidad: string;
  autorizado: number;
  consumido: number;
  lineas: string[];
  consumos: string[];
};
/** Agrupa solo coincidencias exactas de ID y unidad. No empareja por descripción ni convierte unidades. */
export function conciliarOrden(
  raw: unknown,
  rawConsumo: unknown,
  aprobadaId: string,
) {
  const c = cotizacion.safeParse(raw),
    r = datosConsumo.safeParse(rawConsumo);
  if (!c.success || !r.success || c.data.id !== aprobadaId) return null;
  const ids = new Set<string>(),
    grupos = new Map<string, Fila>();
  const sinVinculo: {
    id: string;
    descripcion: string;
    cantidad: number;
    unidad: string;
    tipo: string;
  }[] = [];
  function grupo(producto: string, unidad: string, nombre: string) {
    const key = JSON.stringify([producto, unidad]);
    let g = grupos.get(key);
    if (!g) {
      g = {
        producto,
        unidad,
        nombre,
        autorizado: 0,
        consumido: 0,
        lineas: [],
        consumos: [],
      };
      grupos.set(key, g);
    }
    return g;
  }
  for (const l of c.data.lineas) {
    if (ids.has(l.id)) return null;
    ids.add(l.id);
    if (l.tipo !== "almacenable" || !l.producto_id) {
      sinVinculo.push({
        id: l.id,
        descripcion: l.descripcion,
        cantidad: l.cantidad,
        unidad: l.unidad,
        tipo:
          l.tipo === "servicio"
            ? "Servicio"
            : "Línea sin vínculo de inventario",
      });
      continue;
    }
    const g = grupo(l.producto_id, l.unidad, l.descripcion);
    g.autorizado += mil(l.cantidad);
    g.lineas.push(l.id);
  }
  ids.clear();
  for (const x of r.data.consumos) {
    if (ids.has(x.id)) return null;
    ids.add(x.id);
    const g = grupo(x.producto_id, x.unidad, x.nombre);
    g.consumido += mil(x.cantidad) - mil(x.devuelta);
    g.consumos.push(x.id);
  }
  const filas = [...grupos.values()].map((g) => ({
    ...g,
    autorizado: g.autorizado / 1000,
    consumido: g.consumido / 1000,
    diferencia: (g.consumido - g.autorizado) / 1000,
    estado:
      g.lineas.length === 0
        ? ("sin_coincidencia" as const)
        : g.consumido === g.autorizado
          ? ("coincide" as const)
          : g.consumido > g.autorizado
            ? ("exceso" as const)
            : ("faltante" as const),
  }));
  return {
    filas,
    sinVinculo,
    diferencias: filas.filter((f) => f.diferencia !== 0).length,
  };
}
