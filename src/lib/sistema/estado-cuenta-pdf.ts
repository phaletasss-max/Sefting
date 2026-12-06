import { documentPdf } from "./pdf.ts";
import { tiposMovimiento, type EstadoCuenta } from "./estado-cuenta.ts";

const sol = (n: number) =>
  (n < 0 ? "-S/ " : "S/ ") + (Math.abs(n) / 100).toFixed(2);
const fecha = (s: string) =>
  new Intl.DateTimeFormat("es-PE", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Lima",
  }).format(new Date(s));

export function renderEstadoCuenta(
  c: EstadoCuenta,
  cliente: { nombre: string; documento: string | null },
  empresa: { nombre: string; ruc: string },
  logo: Uint8Array,
  consulta: string,
) {
  const t = c.totales;
  const periodo =
    c.desde || c.hasta
      ? "Periodo: " + (c.desde ?? "inicio") + " al " + (c.hasta ?? "hoy")
      : "Periodo: todo el historial";
  return documentPdf(
    "Estado de cuenta del cliente",
    [
      "Cliente: " +
        cliente.nombre +
        " | Documento: " +
        (cliente.documento ?? "Sin documento"),
      "Consulta: " + fecha(consulta) + " | Moneda: PEN | " + periodo,
      "Saldo anterior: " + sol(c.saldoAnterior),
      "Ventas: " + sol(t.ventas) + " | Anulaciones: " + sol(t.anulaciones),
      "Cobros: " + sol(t.cobros) + " | Devoluciones: " + sol(t.devoluciones),
      "Adelantos recibidos: " +
        sol(t.adelantos) +
        " | Adelantos devueltos: " +
        sol(t.adelantosDevueltos),
      "Saldo del periodo: " + sol(c.saldoFinal),
      "Saldo actual: pendiente de ventas " +
        sol(c.saldoVentas) +
        " - saldo a favor " +
        sol(c.saldoFavor) +
        " = " +
        sol(c.saldo),
      "Movimientos (cargo aumenta la deuda; abono la reduce):",
      ...c.movimientos.map(
        (m) =>
          fecha(m.fecha) +
          " | " +
          m.documento +
          " | " +
          tiposMovimiento[m.tipo] +
          (m.detalle ? " (" + m.detalle + ")" : "") +
          " | Cargo " +
          sol(m.cargo) +
          " | Abono " +
          sol(m.abono) +
          " | Saldo " +
          sol(m.saldo),
      ),
      "Documento informativo interno; no es comprobante tributario.",
    ],
    logo,
    empresa,
  );
}
