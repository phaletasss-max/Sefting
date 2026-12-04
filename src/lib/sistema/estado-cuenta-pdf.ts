import { documentPdf } from "./pdf.ts";
import type { EstadoCuenta } from "./estado-cuenta.ts";
const sol = (n: number) => "S/ " + (n / 100).toFixed(2);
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
  return documentPdf(
    "Estado de cuenta del cliente",
    [
      "Cliente: " +
        cliente.nombre +
        " | Documento: " +
        (cliente.documento ?? "Sin documento"),
      "Consulta: " + fecha(consulta) + " | Moneda: PEN",
      "Ventas: " + sol(c.total) + " | Anulaciones: " + sol(c.anulado),
      "Cobros: " + sol(c.cobrado) + " | Devoluciones: " + sol(c.devuelto),
      "Saldo pendiente: " + sol(c.saldo),
      "Movimientos históricos de ventas registradas (no incluye anticipos aún no integrados ni ajustes fiscales independientes).",
      ...c.movimientos.map(
        (m) =>
          fecha(m.fecha) +
          " | NV-" +
          m.numero +
          " | " +
          m.tipo +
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
