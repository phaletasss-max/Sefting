"use server";
import {z} from "zod";
import {headers} from "next/headers";
import {contextoPublico} from "@/lib/sistema/enlace-cliente-servidor";
import {tokenCliente} from "@/lib/sistema/enlace-cliente";
export async function responderCliente(_prev:{error:string;ok:boolean},form:FormData){
 const p=z.object({token:tokenCliente,nombre:z.string().trim().min(3).max(120),decision:z.enum(["aprobar","rechazar"]),confirmo:z.literal("si")}).safeParse(Object.fromEntries(form));
 const ls=z.array(z.coerce.number().int().positive()).max(100).safeParse(form.getAll("linea"));
 if(!p.success||!ls.success||p.data.decision==="aprobar"&&!ls.data.length)return {error:"Revisa tu selección y confirmación.",ok:false};
 const ctx=await contextoPublico(p.data.token);
 const h=await headers();
 if(!ctx||h.get("origin")!==ctx.origin)return {error:"Enlace no disponible.",ok:false};
 const r=await ctx.client.rpc("responder_cotizacion_publica",{p_huella:ctx.huella,p_ip:ctx.ip,p_agente:ctx.agente,p_aprobar:p.data.decision==="aprobar",p_lineas:p.data.decision==="aprobar"?ls.data:[],p_nombre:p.data.nombre}).abortSignal(AbortSignal.timeout(5000));
 return !r.error&&r.data===true?{error:"",ok:true}:{error:"No se pudo registrar la respuesta. Consulta con el taller si ya respondiste.",ok:false};
}
