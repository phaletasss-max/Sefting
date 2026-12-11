import {z} from "zod";
export const decisionesRevision=z.array(z.object({clave:z.string().min(1).max(80),estado:z.enum(["realizada","diferida"]),motivo:z.string().trim().max(240).optional()}).strict().refine(x=>x.estado==="realizada"?!x.motivo:!!x.motivo&&x.motivo.length>=3)).min(1).max(2000).refine(x=>new Set(x.map(d=>d.clave)).size===x.length);
const monto=z.number().nonnegative().finite();
export const historialRevision=z.object({cantidad:z.number().int().nonnegative(),revisiones:z.array(z.object({
 id:z.uuid(),fecha:z.string(),operador:z.string(),vigente:z.boolean(),subtotal:monto,igv:monto,total:monto,
 lineas:z.array(z.object({clave:z.string(),descripcion:z.string(),estado:z.enum(["realizada","diferida"]),motivo:z.string().nullable()})).min(1).max(2000)
})).max(20)});
