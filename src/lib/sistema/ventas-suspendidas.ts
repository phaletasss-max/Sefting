import { z } from "zod";
export const lineaSuspendida = z.object({
  producto_id: z.string().min(1).max(150),
  nombre: z.string().min(1).max(1000),
  unidad: z.string().max(150),
  almacen: z.string().min(1).max(150),
  existencia: z.number().finite().nonnegative(),
  precio: z.number().finite().min(0.01).max(999999.99),
  cantidad: z
    .string()
    .regex(/^\d{1,3}(\.\d{1,3})?$/)
    .refine((v) => Number(v) > 0),
});
export type LineaSuspendida = z.infer<typeof lineaSuspendida>;
const borrador = z.object({
  id: z.uuid(),
  guardada: z.number().int().nonnegative(),
  lineas: z.array(lineaSuspendida).min(1).max(20),
});
export type VentaSuspendida = z.infer<typeof borrador>;
export const claveLinea = (
  l: Pick<LineaSuspendida, "producto_id" | "almacen">,
) => JSON.stringify([l.producto_id, l.almacen]);
export const claveSuspendidas = (operador: string, cliente: string) =>
  "sefting:suspendidas:v1:" + operador + ":" + (cliente || "mostrador");
const vigencia = 8 * 60 * 60 * 1000;
export function leerSuspendidas(
  texto: string | null,
  ahora: number,
): VentaSuspendida[] {
  if (!texto || texto.length > 500000) return [];
  try {
    const p = z.array(borrador).max(10).safeParse(JSON.parse(texto));
    if (!p.success) return [];
    const vistos = new Set<string>();
    return p.data.filter((v) => {
      if (
        vistos.has(v.id) ||
        v.guardada > ahora ||
        ahora - v.guardada >= vigencia ||
        !validarLineas(v.lineas)
      )
        return false;
      vistos.add(v.id);
      return true;
    });
  } catch {
    return [];
  }
}
export function validarLineas(lineas: unknown): lineas is LineaSuspendida[] {
  const p = z.array(lineaSuspendida).min(1).max(20).safeParse(lineas);
  if (!p.success) return false;
  const claves = new Set(p.data.map(claveLinea));
  return (
    claves.size === p.data.length &&
    p.data.every(
      (l) =>
        Math.floor(
          (Math.round(l.precio * 100) * Math.round(Number(l.cantidad) * 1000) +
            500) /
            1000,
        ) > 0,
    )
  );
}
export function suspenderVenta(
  ventas: VentaSuspendida[],
  id: string,
  lineas: LineaSuspendida[],
  ahora: number,
) {
  if (
    !validarLineas(lineas) ||
    !z.uuid().safeParse(id).success ||
    !Number.isSafeInteger(ahora) ||
    ahora < 0
  )
    return null;
  const otras = ventas.filter((v) => v.id !== id);
  if (otras.length >= 10) return null;
  return [...otras, { id, guardada: ahora, lineas: structuredClone(lineas) }];
}
