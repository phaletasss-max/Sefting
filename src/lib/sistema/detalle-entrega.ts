import {z} from "zod";
export const detalleEntrega=z.object({
 acta:z.uuid(),visita:z.uuid(),venta:z.uuid().nullable(),numero:z.number().int().positive().nullable(),
 comprobante:z.string().nullable(),registrada:z.string(),
 lineas:z.array(z.object({tipo:z.enum(["servicio","repuesto"]),descripcion:z.string(),cantidad:z.number().positive()})).max(10000),
}).refine(d=>(d.venta===null)===(d.numero===null)&&(d.venta!==null||d.lineas.length===0&&d.comprobante===null));
export type DetalleEntrega=z.infer<typeof detalleEntrega>;
export function referenciasEntrega(d:DetalleEntrega){
 return {acta:d.acta,venta:d.numero===null?undefined:"NV01-"+String(d.numero).padStart(6,"0"),
 comprobante:d.comprobante??undefined,
 lineas:d.lineas.map(l=>({cantidad:l.cantidad,unidad:l.tipo==="servicio"?"SERV":"UND",descripcion:l.descripcion})),
 aviso:"Detalle conservado al registrar la entrega. No acredita el estado fiscal actual."};
}
