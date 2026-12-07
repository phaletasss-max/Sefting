import { z } from "zod";
import { periodoActualLima, periodoElegido } from "./regimen.ts";
import type { Hoja } from "./xlsx.ts";

const monto = z.number().finite();
const cantidad = z.number().int().nonnegative();
export const reporteVentas = z.object({
  vista: z.enum(["demo", "ruc"]),
  periodo: z.string().regex(/^\d{4}-\d{2}$/),
  ventas: cantidad,
  total: monto,
  base_cabeceras: monto,
  base_lineas: monto,
  ventas_con_diferencia: cantidad,
  total_clientes: cantidad,
  total_articulos: cantidad,
  clientes: z.array(z.object({
    clave: z.string(),
    nombre: z.string(),
    ventas: cantidad,
    total: monto,
  })).max(1000),
  articulos: z.array(z.object({
    tipo: z.enum(["servicio", "repuesto"]),
    nombre: z.string(),
    ventas: cantidad,
    lineas: cantidad,
    base: monto,
  })).max(1000),
});
export type ReporteVentas = z.infer<typeof reporteVentas>;

export function filtroReporte(vista?: string, periodo?: string) {
  return {
    vista: vista === "ruc" ? "ruc" as const : "demo" as const,
    periodo: periodoElegido(periodo, periodoActualLima()),
  };
}
export function avisosReporte(r: ReporteVentas) {
  const avisos = [
    "Ventas actualmente vigentes, netas de devoluciones parciales, por fecha original de registro en Lima; no es un registro tributario histórico.",
    "Artículos y servicios se agrupan por descripción exacta registrada; no se suman cantidades de unidades distintas.",
  ];
  if (r.ventas_con_diferencia)
    avisos.push(`${r.ventas_con_diferencia} venta(s) con diferencias entre líneas y cabecera; no se redistribuyeron importes.`);
  if (r.total_clientes > r.clientes.length || r.total_articulos > r.articulos.length)
    avisos.push("Solo se muestran las primeras 1000 agrupaciones por sección; los totales generales incluyen todas.");
  return avisos;
}
export function hojasReporteVentas(r: ReporteVentas): Hoja[] {
  return [
    {
      nombre: "Resumen",
      filas: [
        ["Periodo", r.periodo], ["Vista", r.vista],
        ["Ventas vigentes", r.ventas], ["Total con IGV (S/)", r.total],
        ["Base cabeceras (S/)", r.base_cabeceras], ["Base líneas (S/)", r.base_lineas],
        ...avisosReporte(r).map(a => [a]),
      ],
    },
    {
      nombre: "Por cliente",
      filas: [["Cliente", "Ventas", "Total con IGV (S/)"],
        ...r.clientes.map(c => [c.nombre, c.ventas, c.total])],
    },
    {
      nombre: "Por artículo",
      filas: [["Tipo", "Descripción", "Ventas", "Líneas", "Base sin IGV (S/)"],
        ...r.articulos.map(a => [a.tipo, a.nombre, a.ventas, a.lineas, a.base])],
    },
  ];
}
