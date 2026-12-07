import { documentPdf } from "./pdf.ts";
import { avisosReporte, type ReporteVentas } from "./reportes-ventas.ts";

const sol = (n: number) => "S/ " + n.toFixed(2);
export function renderReporteVentas(r: ReporteVentas) {
  return documentPdf("Reporte gerencial de ventas", [
    `Periodo: ${r.periodo} | Vista: ${r.vista.toUpperCase()} | Moneda: PEN`,
    `Ventas vigentes: ${r.ventas} | Total: ${sol(r.total)}`,
    `Base de cabeceras: ${sol(r.base_cabeceras)} | Base de líneas: ${sol(r.base_lineas)}`,
    ...avisosReporte(r),
    "VENTAS POR CLIENTE",
    ...r.clientes.map(c => `${c.nombre} | ${c.ventas} ventas | ${sol(c.total)}`),
    "VENTAS POR ARTÍCULO O SERVICIO (BASE SIN IGV)",
    ...r.articulos.map(a => `${a.tipo}: ${a.nombre} | ${a.ventas} ventas | ${a.lineas} líneas | ${sol(a.base)}`),
    "Documento informativo interno, sin validez tributaria.",
  ]);
}
