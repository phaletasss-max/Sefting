import { z } from "zod";
const entero=z.number().int().nonnegative().max(999999999999);
export const contextoSolicitud=z.object({
  taller:z.boolean().optional(),taller_habilitado:z.boolean().optional(),
  id:z.uuid(), base:entero, igv:entero, cobrado:entero, requiere_revision_fiscal:z.boolean(),
  lineas:z.array(z.object({id:z.uuid(),tipo:z.enum(["servicio","repuesto"]).optional(),descripcion:z.string(),almacen:z.string(),origenes:z.array(z.object({id:z.uuid(),consumo:z.uuid(),almacen:z.string(),disponible:entero})).max(100).optional(),cantidad:entero.positive(),devuelta:entero.optional().default(0),base:entero,igv:entero})).min(1).max(100),
});
export type ContextoSolicitud=z.infer<typeof contextoSolicitud>;
export const propuestaDevolucion=z.object({
  id:z.uuid(),venta_id:z.uuid(),estado:z.literal("propuesta"),base:entero,igv:entero,total:entero,
  neto_nuevo:entero,reembolso:entero,saldo_nuevo:entero,reduccion_deuda:entero,requiere_revision_fiscal:z.boolean(),
  partidas:z.array(z.object({linea_id:z.uuid(),cantidad:entero.positive(),base:entero,igv:entero,total:entero,cantidad_restante:entero,devolver_stock:z.boolean(),origen_id:z.uuid().nullable()})).min(1).max(100),
}).refine(r=>r.base+r.igv===r.total&&r.reembolso+r.reduccion_deuda===r.total&&r.partidas.reduce((s,p)=>s+p.total,0)===r.total);
export type PropuestaDevolucion=z.infer<typeof propuestaDevolucion>;
export const origenReembolsoBanco=z.object({cobro:z.uuid(),ingreso:z.uuid(),cuenta:z.uuid(),nombre:z.string(),medio:z.enum(["transferencia","tarjeta","yape","plin"])});
export type OrigenReembolsoBanco=z.infer<typeof origenReembolsoBanco>;
// PT-09.3: última NC parcial de la propuesta (migración 20261218130000).
export const notaParcialSolicitud=z.object({id:z.uuid(),serie:z.string(),numero:z.number().int(),estado:z.enum(["preparado","enviando","pendiente","incierto","aceptado","rechazado"]),mensaje:z.string().nullable(),motivo:z.string(),total:z.coerce.number(),pdf:z.string().nullable()});
export const historialSolicitud=z.array(z.object({propuesta:propuestaDevolucion,motivo:z.string(),registrada:z.string(),ejecutada:z.string().nullable().optional(),otra_ejecutada:z.boolean().optional(),motivo_bloqueo:z.string().nullable().optional(),banco:origenReembolsoBanco.nullable().optional(),nota_parcial:notaParcialSolicitud.nullable().optional()})).max(100);
export function cantidadesSolicitud(form:FormData){
  const ids=form.getAll("linea"), cantidades=form.getAll("cantidad");
  if(ids.length!==cantidades.length||ids.length>100)return null;
  const parsed=z.array(z.object({linea:z.uuid(),cantidad:z.string().regex(/^\d{1,5}(\.\d{1,3})?$/)})).safeParse(ids.map((linea,i)=>({linea,cantidad:cantidades[i]})));
  if(!parsed.success||new Set(parsed.data.map(l=>l.linea)).size!==ids.length)return null;
  const lineas=parsed.data.filter(l=>Number(l.cantidad)>0).map(l=>({linea_id:l.linea,cantidad:Math.round(Number(l.cantidad)*1000),devolver_stock:form.get("stock_"+l.linea)==="si"}));
  const resultado=[];
  for(const l of lineas){
    const raw=form.get("origen_"+l.linea_id);
    if(raw===null||raw===""){resultado.push(l);continue;}
    const origen=z.uuid().safeParse(raw);
    if(!origen.success)return null;
    resultado.push({...l,origen_id:origen.data});
  }
  return resultado.length?resultado:null;
}
