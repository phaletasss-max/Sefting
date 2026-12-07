import { z } from "zod";
import type { Hoja } from "./xlsx.ts";
import { documentPdf } from "./pdf.ts";

export const reporteMecanicos = z.object({
  vista:z.enum(["demo","ruc"]),
  periodo:z.string(),
  ventas:z.number().int().nonnegative(),
  total:z.number().finite(),
  grupos:z.array(z.object({
    grupo:z.enum(["responsable","sin_responsable","mostrador"]),
    responsable_id:z.uuid().nullable(),
    nombre:z.string(),
    ventas:z.number().int().nonnegative(),
    total:z.number().finite(),
  })),
});
export type ReporteMecanicos=z.infer<typeof reporteMecanicos>;
export const criterioMecanicos="Atribución por responsable actual de la orden, no por ejecución histórica ni comisiones. Mostrador y taller sin responsable se informan por separado. Venta vigente neta por fecha original de registro Lima.";
export function reporteMecanicosCuadra(r:ReporteMecanicos) {
  const cent=(n:number)=>Math.round(n*100);
  return r.grupos.reduce((s,g)=>s+g.ventas,0)===r.ventas
    && r.grupos.reduce((s,g)=>s+cent(g.total),0)===cent(r.total);
}
export function hojasMecanicos(r:ReporteMecanicos):Hoja[] {
  return [
    {nombre:"Resumen",filas:[["Periodo",r.periodo],["Vista",r.vista],["Ventas",r.ventas],["Total PEN",r.total],[criterioMecanicos]]},
    {nombre:"Responsables",filas:[["Grupo","Nombre","Ventas","Total PEN"],...r.grupos.map(g=>[g.grupo,g.nombre,g.ventas,g.total])]},
  ];
}
export function renderMecanicos(r:ReporteMecanicos) {
  return documentPdf("Ventas por responsable",[
    "Periodo "+r.periodo+" | Vista "+r.vista+" | Total PEN "+r.total.toFixed(2),
    criterioMecanicos,
    ...r.grupos.map(g=>g.nombre+" | "+g.ventas+" ventas | S/ "+g.total.toFixed(2)),
  ]);
}
