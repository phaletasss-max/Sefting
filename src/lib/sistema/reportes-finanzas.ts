import { z } from "zod";
import type { Hoja } from "./xlsx.ts";
import { documentPdf } from "./pdf.ts";
import { diaLima, tramos, type ReporteCxc } from "./cxc.ts";
import { numeroVenta } from "./ventas.ts";

const monto = z.number().finite();
export const reporteCxp = z.object({
  estado: z.enum(["pendientes", "todas"]),
  corte: z.string(),
  cantidad: z.number().int().nonnegative(),
  saldo_total: monto,
  saldo_compras: monto,
  saldo_manual: monto,
  saldo_vencido: monto,
  credito_total: monto,
  saldo_favor: monto,
  filas: z.array(z.object({
    origen: z.enum(["compra", "manual"]),
    id: z.uuid(),
    referencia: z.string(),
    acreedor: z.string(),
    concepto: z.string(),
    fecha: z.string(),
    vence: z.string().nullable(),
    total: monto,
    pagado: monto,
    saldo: monto,
    credito: monto,
    saldo_favor: monto,
    anulada: z.boolean(),
  })).max(1000),
});
export type ReporteCxp = z.infer<typeof reporteCxp>;
const sol = (n: number) => "S/ " + n.toFixed(2);
export function reporteCxpCuadra(r: ReporteCxp) {
  const cent = (n: number) => Math.round(n * 100);
  return cent(r.saldo_compras) + cent(r.saldo_manual) === cent(r.saldo_total)
    && r.filas.every(f => {
      const neto = cent(f.total)-cent(f.pagado)-cent(f.credito);
      return f.anulada
        ? f.origen === "manual" && cent(f.saldo) === 0 && cent(f.saldo_favor) === 0
        : cent(f.saldo) === Math.max(neto,0) && cent(f.saldo_favor) === Math.max(-neto,0);
    })
    && (r.cantidad > 1000 || (
      r.filas.reduce((s,f)=>s+cent(f.credito),0) === cent(r.credito_total)
      && r.filas.reduce((s,f)=>s+cent(f.saldo_favor),0) === cent(r.saldo_favor)
    ))
    && r.filas.length === Math.min(r.cantidad, 1000)
    && (r.cantidad > 1000 || r.filas.reduce((s,f) => s + cent(f.saldo),0) === cent(r.saldo_total));
}
const nota = (r: ReporteCxp) => r.cantidad > r.filas.length
  ? "Detalle limitado a 1000 cuentas; los totales incluyen todas."
  : "Detalle completo de las cuentas seleccionadas.";
export function hojasCxp(r: ReporteCxp): Hoja[] {
  return [
    { nombre: "Resumen", filas: [
      ["Fecha de consulta",r.corte],["Estado",r.estado],["Cuentas",r.cantidad],
      ["Saldo total PEN",r.saldo_total],["Saldo compras PEN",r.saldo_compras],
      ["Saldo manual PEN",r.saldo_manual],["Saldo vencido PEN",r.saldo_vencido],["Créditos confirmados PEN",r.credito_total],["Saldo a favor PEN",r.saldo_favor],[nota(r)],
    ] },
    { nombre: "Cuentas por pagar", filas: [
      ["Origen","Referencia","Acreedor","Concepto","Fecha","Vence","Total original PEN","Pagado PEN","Crédito PEN","Saldo PEN","Saldo a favor PEN","Estado"],
      ...r.filas.map(f => [f.origen,f.referencia,f.acreedor,f.concepto,f.fecha,f.vence,f.total,f.pagado,f.credito,f.saldo,f.saldo_favor,f.anulada?"Anulada":"Vigente"]),
    ] },
  ];
}
export function renderCxp(r: ReporteCxp) {
  return documentPdf("Cuentas por pagar",[
    "Consulta: " + r.corte + " | Estado: " + r.estado + " | Moneda: PEN",
    "Cuentas: " + r.cantidad + " | Saldo total: " + sol(r.saldo_total),
    "Compras: " + sol(r.saldo_compras) + " | Manuales: " + sol(r.saldo_manual) + " | Vencido: " + sol(r.saldo_vencido),
    "Créditos: " + sol(r.credito_total) + " | Saldo a favor (no compensado): " + sol(r.saldo_favor),
    nota(r),
    ...r.filas.map(f => f.referencia + " | " + f.acreedor + " | Vence: " + (f.vence ?? "Sin fecha") + " | Saldo: " + sol(f.saldo) + " | Crédito: " + sol(f.credito) + " | A favor: " + sol(f.saldo_favor) + (f.anulada?" | Anulada":"")),
    "Documento informativo interno; saldos actuales, no históricos.",
  ]);
}
export function renderCxc(r: ReporteCxc) {
  return documentPdf("Cuentas por cobrar",[
    "Corte: " + r.corte + " | Vista: " + r.vista.toUpperCase() + " | Moneda: PEN",
    "Saldo total: " + sol(r.total) + " | Saldo filtrado: " + sol(r.total_filtrado) + " | Ventas: " + r.cantidad,
    "Antigüedad 0-30: " + sol(r.saldos[0]) + " | 31-60: " + sol(r.saldos[1]) + " | 61-90: " + sol(r.saldos[2]) + " | Más de 90: " + sol(r.saldos[3]),
    "Resumen por cliente de las ventas pendientes según los filtros. Los saldos a favor son los disponibles al momento de consulta.",
    ...r.clientes.map(c => c.cliente + " | " + c.ventas + " ventas | Saldo: " + sol(c.total) + " | A favor: " + sol(c.saldo_favor)),
    "Documento informativo interno; el detalle de las ventas se encuentra en el Excel.",
  ]);
}

/** Resumen por cliente y ventas pendientes. */
export function hojasCxc(r: ReporteCxc): Hoja[] {
  return [
      {
        nombre: "Resumen",
        filas: [
          ["Corte", "Vista", "Moneda", "Saldo total", "Saldo filtrado"],
          [
            r.corte,
            r.vista === "ruc" ? "Declaración" : "General",
            "PEN",
            r.total,
            r.total_filtrado,
          ],
          ["Antigüedad desde la fecha de venta (Lima)"],
          ["Cliente", "Documento", ...tramos, "Total", "Saldo a favor"],
          ...r.clientes.map((c) => [
            c.cliente + (c.cliente_id ? "" : " (sin cliente registrado)"),
            c.documento,
            ...c.tramos,
            c.total,
            c.saldo_favor,
          ]),
        ],
        anchos: [42, 16, 16, 16, 16, 16, 16, 16],
      },
      {
        nombre: "Ventas pendientes",
        filas: [
          [
            "Venta",
            "Cliente",
            "Documento",
            "Placa",
            "Fecha Lima",
            "Días",
            "Tramo",
            "Total PEN",
            "Saldo PEN",
          ],
          ...r.ventas.map((v) => [
            numeroVenta(v.numero),
            v.cliente,
            v.documento,
            v.placa,
            diaLima(new Date(v.registrada)),
            v.dias,
            tramos[v.tramo],
            v.total,
            v.saldo,
          ]),
        ],
        anchos: [15, 40, 20, 14, 15, 10, 12, 16, 16],
      },
  ];
}
