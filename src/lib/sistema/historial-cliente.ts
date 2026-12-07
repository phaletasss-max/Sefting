import type { EstadoCuenta } from "./estado-cuenta.ts";
import { z } from "zod";
export const seccionesHistorial = [
  "vehiculos",
  "visitas",
  "cotizaciones",
  "ventas",
  "cobros",
  "deuda",
] as const;
export type SeccionHistorial = (typeof seccionesHistorial)[number];
export const porPaginaHistorial = 25;
export function filtrosHistorial(query: Record<string, unknown>) {
  const seccion = z
    .enum(seccionesHistorial)
    .catch("cotizaciones")
    .parse(query.seccion);
  const pagina = z.coerce
    .number()
    .int()
    .min(1)
    .max(100000)
    .catch(1)
    .parse(query.pagina);
  return {
    seccion,
    pagina,
    desde: (pagina - 1) * porPaginaHistorial,
    hasta: pagina * porPaginaHistorial - 1,
  };
}
export function movimientosHistorial(
  c: EstadoCuenta,
  seccion: "ventas" | "cobros",
) {
  const propias = new Set(
    c.movimientos
      .filter((m) => m.tipo === "venta" && m.venta_id)
      .map((m) => m.venta_id),
  );
  const anuladas = new Set(
    c.movimientos.filter((m) => m.tipo === "anulacion").map((m) => m.venta_id),
  );
  return [...c.movimientos]
    .reverse()
    .filter((m) =>
      seccion === "ventas"
        ? m.tipo === "venta"
        : m.tipo !== "venta" && m.tipo !== "anulacion",
    )
    .map((m) => ({
      ...m,
      ventaPropia: !!m.venta_id && propias.has(m.venta_id),
      anulada: m.tipo === "venta" && anuladas.has(m.venta_id),
    }));
}
