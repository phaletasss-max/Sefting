import { z } from "zod";
import type { Hoja } from "./xlsx.ts";
import { documentPdf } from "./pdf.ts";

const n = z.number().finite();
const producto = { producto_id: z.string(), nombre: z.string(), unidad: z.string() };
export const reporteInventario = z.object({
  periodo: z.string(), corte: z.string(), stock_fecha: z.string(),
  total_rotacion: z.number().int().nonnegative(),
  total_criticos: z.number().int().nonnegative(),
  rotacion: z.array(z.object({ ...producto, inicial:n, final:n, salidas:n, retornos:n, neto:n, promedio:n, rotacion:n.nullable() })).max(1000),
  criticos: z.array(z.object({ ...producto, fisico:n, reservado:n, disponible:n, stock_minimo:n, stock_maximo:n.nullable(), sugerido:n })).max(1000),
});
export type ReporteInventario = z.infer<typeof reporteInventario>;
export function avisosInventario(r: ReporteInventario) {
  const avisos = [
    "Rotación operativa aproximada por producto: salidas netas de venta y taller / promedio del stock inicial y final. No es rotación contable.",
    "El saldo histórico incluye tránsito; el stock crítico es actual, descuenta reservas y excluye tránsito. No se suman unidades de productos distintos.",
    "Una rotación sin dato indica promedio no positivo o retornos mayores que salidas.",
  ];
  if (r.total_rotacion > r.rotacion.length || r.total_criticos > r.criticos.length)
    avisos.push("Detalle limitado a 1000 productos por sección; los conteos incluyen todos.");
  return avisos;
}
export function hojasInventario(r: ReporteInventario): Hoja[] {
  return [
    { nombre:"Resumen", filas:[["Periodo",r.periodo],["Corte rotación",r.corte],["Stock actual",r.stock_fecha],["Productos con rotación",r.total_rotacion],["Productos críticos",r.total_criticos],...avisosInventario(r).map(a=>[a])] },
    { nombre:"Rotación", filas:[["Código","Producto","Unidad","Inicial","Final","Salidas","Retornos","Neto","Promedio","Rotación"],...r.rotacion.map(a=>[a.producto_id,a.nombre,a.unidad,a.inicial,a.final,a.salidas,a.retornos,a.neto,a.promedio,a.rotacion])] },
    { nombre:"Stock crítico", filas:[["Código","Producto","Unidad","Físico","Reservado","Disponible","Mínimo","Máximo","Sugerido"],...r.criticos.map(a=>[a.producto_id,a.nombre,a.unidad,a.fisico,a.reservado,a.disponible,a.stock_minimo,a.stock_maximo,a.sugerido])] },
  ];
}
export function renderInventario(r: ReporteInventario) {
  return documentPdf("Reporte de inventario",[
    "Periodo: "+r.periodo+" | Corte: "+r.corte+" | Stock actual: "+r.stock_fecha,
    ...avisosInventario(r),
    "ROTACIÓN: "+r.total_rotacion+" productos",
    ...r.rotacion.map(a=>a.producto_id+" | "+a.nombre+" | "+a.unidad+" | Inicial "+a.inicial+" | Final "+a.final+" | Salida neta "+a.neto+" | Rotación "+(a.rotacion ?? "Sin dato")),
    "STOCK CRÍTICO: "+r.total_criticos+" productos",
    ...r.criticos.map(a=>a.producto_id+" | "+a.nombre+" | "+a.unidad+" | Físico "+a.fisico+" | Reservado "+a.reservado+" | Disponible "+a.disponible+" | Sugerido "+a.sugerido),
  ]);
}
