import { createHash, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import { z } from "zod";

export const tokenCliente = z.string().regex(/^[A-Za-z0-9_-]{43}$/).refine(t=>Buffer.from(t,"base64url").length===32&&Buffer.from(t,"base64url").toString("base64url")===t);
export function huellaCliente(token:string){
 return createHash("sha256").update(tokenCliente.parse(token),"utf8").digest("hex");
}
export function generarTokenCliente(){
 const token=randomBytes(32).toString("base64url");
 return {token,huella:huellaCliente(token)};
}
export function origenCliente(value:string|undefined){
 try{
  const url=new URL(value??"");
  if(url.protocol!=="https:"||url.username||url.password||url.pathname!=="/"||url.search||url.hash)return null;
  return url.origin;
 }catch{return null;}
}
// Solo confiar en la cabecera de Vercel en un despliegue configurado explícitamente.
export function ipCliente(headers:Pick<Headers,"get">,vercel:boolean){
 if(!vercel)return null;
 const ip=headers.get("x-vercel-forwarded-for")?.trim();
 return ip&&isIP(ip)!==0?ip:null;
}
const monto=z.number().finite().nonnegative();
export const cotizacionPublica=z.strictObject({
 vence:z.string().datetime({offset:true}),subtotal:monto,igv:monto,total:monto,
 condiciones:z.string(),garantia:z.string(),lineas:z.array(z.strictObject({
  orden:z.number().int().positive(),descripcion:z.string(),cantidad:z.number().positive(),unidad:z.string(),total:monto
 })).min(1).max(100)
}).refine(c=>new Set(c.lineas.map(l=>l.orden)).size===c.lineas.length&&
 Math.round(c.total*100)===c.lineas.reduce((s,l)=>s+Math.round(l.total*100),0)&&
 Math.round(c.total*100)===Math.round(c.subtotal*100)+Math.round(c.igv*100));
export type CotizacionPublica=z.infer<typeof cotizacionPublica>;

// PT-25.1 · Estado de la orden en el portal del cliente.
export const estadosOrdenPublica = {
 pendiente:"Recibido",en_diagnostico:"En diagnóstico",esperando_aprobacion:"Esperando su aprobación",
 esperando_repuestos:"Esperando repuestos",en_reparacion:"En reparación",control_calidad:"Control de calidad",
 terminado:"Listo para recoger",entregado:"Entregado",
} as const;
const estadoOrden=z.enum(Object.keys(estadosOrdenPublica) as [keyof typeof estadosOrdenPublica,...(keyof typeof estadosOrdenPublica)[]]);
const instante=z.string().datetime({offset:true});
export const ordenPublica=z.strictObject({
 codigo:z.string(),placa:z.string(),vehiculo:z.string(),estado:estadoOrden,estado_desde:instante,
 ingreso:instante,salida:instante.nullable(),fecha_prometida:instante.nullable(),
 tareas_total:z.number().int().nonnegative(),tareas_terminadas:z.number().int().nonnegative(),
 linea:z.array(z.strictObject({fecha:instante,tipo:z.enum(["apertura","estado","acta"]),
  estado:estadoOrden.nullable(),acta:z.enum(["ingreso","salida"]).nullable()})).max(500),
}).refine(o=>o.tareas_terminadas<=o.tareas_total);
export type OrdenPublica=z.infer<typeof ordenPublica>;
