import { importeCentimos } from "./caja-control.ts";
export type Moneda = "PEN" | "USD";
const escala = 1000000n,
  maximo = 999999999999n;
export function tasaEntera(s: string) {
  if (!/^\d{1,4}(?:[.,]\d{1,6})?$/.test(s)) return null;
  const [a, b = ""] = s.replace(",", ".").split(".");
  const n = BigInt(a) * escala + BigInt(b.padEnd(6, "0"));
  return n > 0n ? n : null;
}
function redondear(n: bigint, d: bigint) {
  return (n + d / 2n) / d;
}
export function convertirCentimos(
  n: number,
  de: Moneda,
  a: Moneda,
  tasa: string,
) {
  if (!Number.isSafeInteger(n) || n < 0 || BigInt(n) > maximo) return null;
  const t = tasaEntera(tasa);
  if (t === null) return null;
  const r =
    de === a
      ? BigInt(n)
      : de === "USD"
        ? redondear(BigInt(n) * t, escala)
        : redondear(BigInt(n) * escala, t);
  return r <= maximo ? Number(r) : null;
}
function fechaValida(s: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
export type CobroMoneda = {
  moneda: Moneda;
  importe: number;
  tasa: string;
  fecha: string;
  aplicado: number;
  equivalentePen: number;
};
export type VentaMoneda = {
  moneda: Moneda;
  total: number;
  tasa: string;
  fecha: string;
  totalPen: number;
  cobros: CobroMoneda[];
};
export function crearVentaMoneda(
  moneda: Moneda,
  importe: string,
  tasa: string,
  fecha: string,
): VentaMoneda | null {
  const total = importeCentimos(importe),
    t = tasaEntera(tasa);
  if (total === null || t === null || !fechaValida(fecha)) return null;
  const totalPen = convertirCentimos(total, moneda, "PEN", tasa);
  return totalPen === null || totalPen === 0
    ? null
    : { moneda, total, tasa, fecha, totalPen, cobros: [] };
}
export function resumenMoneda(v: VentaMoneda) {
  const aplicado = v.cobros.reduce((s, c) => s + c.aplicado, 0),
    recibidoPen = v.cobros.reduce((s, c) => s + c.equivalentePen, 0);
  const saldo = v.total - aplicado;
  const saldoHistoricoPen = convertirCentimos(saldo, v.moneda, "PEN", v.tasa)!;
  const aplicadoHistoricoPen = v.totalPen - saldoHistoricoPen;
  return {
    saldo,
    aplicado,
    recibidoPen,
    saldoHistoricoPen,
    aplicadoHistoricoPen,
    diferenciaReferencial: recibidoPen - aplicadoHistoricoPen,
  };
}
export function agregarCobroMoneda(
  v: VentaMoneda,
  d: { moneda: Moneda; importe: string; tasa: string; fecha: string },
): { ok: true; venta: VentaMoneda } | { ok: false; error: string } {
  const fail = (error: string) => ({ ok: false as const, error });
  const importe = importeCentimos(d.importe);
  if (importe === null || tasaEntera(d.tasa) === null || !fechaValida(d.fecha))
    return fail("Revisa importe, fecha y tipo de cambio positivo.");
  if (d.fecha < v.fecha || v.cobros.some((c) => c.fecha > d.fecha))
    return fail(
      "Registra cobros en orden de fecha posterior o igual a la venta.",
    );
  if (v.cobros.length >= 100) return fail("Máximo 100 cobros de prueba.");
  const aplicado = convertirCentimos(importe, d.moneda, v.moneda, d.tasa),
    equivalentePen = convertirCentimos(importe, d.moneda, "PEN", d.tasa);
  if (
    aplicado === null ||
    equivalentePen === null ||
    aplicado <= 0 ||
    equivalentePen <= 0
  )
    return fail("Conversión fuera de rango o inferior a un céntimo.");
  if (aplicado > resumenMoneda(v).saldo)
    return fail("El cobro convertido supera el saldo de la venta.");
  return {
    ok: true,
    venta: {
      ...v,
      cobros: [
        ...v.cobros,
        {
          moneda: d.moneda,
          importe,
          tasa: d.tasa,
          fecha: d.fecha,
          aplicado,
          equivalentePen,
        },
      ],
    },
  };
}
