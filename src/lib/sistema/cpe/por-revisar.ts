/**
 * Ventas cuyo comprobante o nota quedó rechazado o sin respuesta clara de SUNAT (PT-36.1).
 * Una nota rechazada deja de contar cuando la misma venta tiene otra posterior que sí avanzó.
 */
import { z } from "zod";

const fila = z.object({
  venta_id: z.uuid(),
  estado: z.string(),
  actualizada: z.string(),
});
const malos = ["rechazado", "incierto"];

export function ventasPorRevisar(comprobantes: unknown, ...notas: unknown[]) {
  const c = z.array(fila).safeParse(comprobantes);
  const n = notas.map((x) => z.array(fila).safeParse(x));
  if (!c.success || n.some((x) => !x.success)) return null;
  const ventas = new Set(
    c.data.filter((x) => malos.includes(x.estado)).map((x) => x.venta_id),
  );
  for (const lista of n) {
    const ultima = new Map<string, z.infer<typeof fila>>();
    for (const x of lista.data ?? []) {
      const previa = ultima.get(x.venta_id);
      if (!previa || Date.parse(x.actualizada) > Date.parse(previa.actualizada))
        ultima.set(x.venta_id, x);
    }
    for (const x of ultima.values())
      if (malos.includes(x.estado)) ventas.add(x.venta_id);
  }
  return [...ventas];
}
