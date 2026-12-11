import {z} from "zod";
const cantidad=z.number().finite().nonnegative();
const origen=z.object({consumo:z.uuid(),movimiento:z.uuid(),almacen:z.string(),cantidad:cantidad.positive(),devuelta:cantidad,neta:cantidad,verificado:z.boolean()});
const linea=z.object({id:z.uuid(),tipo:z.enum(["servicio","repuesto"]),descripcion:z.string(),cantidad:cantidad.positive(),producto:z.string().nullable(),consumo_neto:cantidad,estado:z.enum(["sin_stock","conciliado","no_conciliado"]),origenes:z.array(origen).max(5000)});
export const trazabilidadTaller=z.object({venta:z.uuid(),orden:z.uuid().nullable(),estado:z.enum(["sin_cierre","limite","anulada","revisada"]),lineas:z.array(linea).max(2000)}).refine(r=>{
 if(new Set(r.lineas.map(l=>l.id)).size!==r.lineas.length)return false;
 const mil=(v:number)=>Math.round(v*10000);
 return r.lineas.every(l=>new Set(l.origenes.map(o=>o.consumo)).size===l.origenes.length&&
 l.origenes.every(o=>mil(o.cantidad)-mil(o.devuelta)===mil(o.neta))&&
 l.origenes.reduce((n,o)=>n+mil(o.neta),0)===mil(l.consumo_neto)&&
 (l.estado!=="conciliado"||l.tipo==="repuesto"&&l.producto!==null&&mil(l.consumo_neto)===mil(l.cantidad)&&l.origenes.every(o=>o.verificado))&&
 (l.estado!=="sin_stock"||l.tipo==="servicio"&&l.producto===null&&l.origenes.length===0));
});
