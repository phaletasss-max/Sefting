import { z } from "zod";

const n = z.coerce.number();

/** Venta suspendida abierta, como la lista `listar_ventas_suspendidas_erp`. */
export const ventaSuspendida = z.object({
  id: z.uuid(),
  estado: z.enum(["suspendida", "retomada"]),
  actualizada: z.string(),
  cliente_id: z.uuid().nullable(),
  cliente: z.string(),
  creada_por: z.string(),
  propia: z.boolean(),
  lineas: n,
  total: n,
});
export type VentaSuspendida = z.infer<typeof ventaSuspendida>;

export function leerSuspendidas(datos: unknown): VentaSuspendida[] | null {
  const r = z.array(ventaSuspendida).safeParse(datos);
  return r.success ? r.data : null;
}

/** Respuesta de `retomar_venta_suspendida`: líneas con precio guardado, precio y stock actuales. */
export const ventaRetomada = z.object({
  id: z.uuid(),
  cliente_id: z.uuid().nullable(),
  lineas: z.array(
    z.object({
      producto_id: z.string(),
      nombre: z.string(),
      unidad: z.string(),
      almacen: z.string(),
      cantidad: n,
      precio_guardado: n,
      precio: n.nullable(),
      existencia: n,
    }),
  ),
});
export type VentaRetomada = z.infer<typeof ventaRetomada>;

export function leerRetomada(datos: unknown) {
  const r = ventaRetomada.safeParse(datos);
  return r.success ? r.data : null;
}
