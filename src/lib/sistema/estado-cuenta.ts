import { z } from "zod";
const importe = z.number().finite().min(0).max(9999999999.99);
const fecha = z.string().refine((v) => Number.isFinite(Date.parse(v)));
export const ventaCuenta = z.object({
  id: z.uuid(),
  numero: z.number().int().positive(),
  registrada: fecha,
  total: importe,
  cobrado: importe,
  cobrado_bruto: importe,
  devuelto: importe,
  saldo: importe,
  anulada: fecha.nullable(),
});
export const cobroCuenta = z.object({
  id: z.uuid(),
  venta_id: z.uuid(),
  importe,
  registrado: fecha,
  medio: z.string(),
});
export const devolucionCuenta = z.object({
  id: z.uuid(),
  venta_id: z.uuid(),
  importe,
  registrada: fecha,
});
export type VentaCuenta = z.infer<typeof ventaCuenta>;
export type MovimientoCuenta = {
  id: string;
  fecha: string;
  tipo: "Venta" | "Cobro" | "Anulación" | "Devolución";
  numero: number;
  cargo: number;
  abono: number;
  detalle: string;
};
export const centimos = (n: number) => Math.round(n * 100);
export function construirCuenta(
  ventas: VentaCuenta[],
  cobros: z.infer<typeof cobroCuenta>[],
  devoluciones: z.infer<typeof devolucionCuenta>[],
) {
  const mapa = new Map(ventas.map((v) => [v.id, v]));
  if (mapa.size !== ventas.length) return null;
  const movimientos: MovimientoCuenta[] = [];
  let total = 0,
    cobrado = 0,
    devuelto = 0,
    saldo = 0,
    anulado = 0;
  for (const v of ventas) {
    const bruto = cobros
      .filter((c) => c.venta_id === v.id)
      .reduce((s, c) => s + centimos(c.importe), 0);
    const devol = devoluciones
      .filter((c) => c.venta_id === v.id)
      .reduce((s, c) => s + centimos(c.importe), 0);
    if (
      bruto !== centimos(v.cobrado_bruto) ||
      devol !== centimos(v.devuelto) ||
      bruto - devol !== centimos(v.cobrado)
    )
      return null;
    const t = centimos(v.total),
      s = centimos(v.saldo);
    if (s !== (v.anulada ? 0 : t - bruto)) return null;
    total += t;
    cobrado += bruto;
    devuelto += devol;
    saldo += s;
    movimientos.push({
      id: v.id,
      fecha: v.registrada,
      tipo: "Venta",
      numero: v.numero,
      cargo: t,
      abono: 0,
      detalle: "",
    });
    if (v.anulada) {
      anulado += t;
      movimientos.push({
        id: v.id + "-anulacion",
        fecha: v.anulada,
        tipo: "Anulación",
        numero: v.numero,
        cargo: 0,
        abono: t,
        detalle: "",
      });
    }
  }
  for (const c of cobros) {
    const v = mapa.get(c.venta_id);
    if (!v) return null;
    movimientos.push({
      id: c.id,
      fecha: c.registrado,
      tipo: "Cobro",
      numero: v.numero,
      cargo: 0,
      abono: centimos(c.importe),
      detalle: c.medio,
    });
  }
  for (const d of devoluciones) {
    const v = mapa.get(d.venta_id);
    if (!v) return null;
    movimientos.push({
      id: d.id,
      fecha: d.registrada,
      tipo: "Devolución",
      numero: v.numero,
      cargo: centimos(d.importe),
      abono: 0,
      detalle: "",
    });
  }
  if (
    total - anulado - cobrado + devuelto !== saldo ||
    ![total, anulado, cobrado, devuelto, saldo].every(Number.isSafeInteger)
  )
    return null;
  movimientos.sort(
    (a, b) =>
      Date.parse(a.fecha) - Date.parse(b.fecha) || a.id.localeCompare(b.id),
  );
  let acumulado = 0;
  return {
    total,
    anulado,
    cobrado,
    devuelto,
    saldo,
    movimientos: movimientos.map((m) => ({
      ...m,
      saldo: (acumulado += m.cargo - m.abono),
    })),
  };
}
export type EstadoCuenta = NonNullable<ReturnType<typeof construirCuenta>>;
