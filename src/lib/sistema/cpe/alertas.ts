import {z} from "zod";
const estado=z.enum(["enviando","pendiente","incierto","rechazado"]);
const ambiente=z.enum(["pruebas","produccion"]);
export const filaAlertaFiscal=z.object({
 id:z.uuid(),venta_id:z.uuid(),serie:z.string().regex(/^[BF][A-Z0-9]{3}$/),
 numero:z.number().int().positive(),estado,ambiente,actualizada:z.string().refine(x=>Number.isFinite(Date.parse(x))),
});
export function resumenAlertasFiscales(raw:unknown, notas:unknown){
 const esquema=z.array(filaAlertaFiscal).max(50);
 const a=esquema.safeParse(raw),b=esquema.safeParse(notas);
 if(!a.success||!b.success)return null;
 const filas=[...a.data.map(x=>({...x,tipo:"Comprobante" as const})),...b.data.map(x=>({...x,tipo:"Nota de crédito" as const}))];
 return filas.sort((x,y)=>Date.parse(y.actualizada)-Date.parse(x.actualizada)||x.id.localeCompare(y.id));
}
