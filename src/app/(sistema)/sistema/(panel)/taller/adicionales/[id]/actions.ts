"use server";
import {z} from "zod";
import {alcanceConsolidado} from "@/lib/sistema/adicional-ot";
import {decisionesRevision} from "@/lib/sistema/revision-ejecucion";
import {requireAccess} from "@/lib/sistema/auth";
import {notFound,redirect} from "next/navigation";
import {generarTokenCliente,origenCliente} from "@/lib/sistema/enlace-cliente";

export async function gestionarAdicional(_prev:{error:string},form:FormData){
 const {client,profile}=await requireAccess();
 if(!["admin","vendedor"].includes(profile.rol))notFound();
 const p=z.object({id:z.uuid(),orden:z.uuid(),accion:z.enum(["enviar","aprobar","rechazar"]),motivo:z.string().trim().min(3).max(240),nombre:z.string().trim().max(120).optional()}).safeParse(Object.fromEntries(form));
 if(!p.success)return {error:"Revisa los datos y el motivo."};
 const d=p.data;
 const ls=z.array(z.coerce.number().int().positive()).max(100).safeParse(form.getAll("linea"));
 if(!ls.success)return {error:"Revisa las líneas."};
 if(d.accion==="enviar"&&profile.rol!=="admin")return {error:"Solo administración puede enviar."};
 const r=d.accion==="enviar"?await client.rpc("enviar_adicional_ot_erp",{p_id:d.id,p_orden:d.orden,p_motivo:d.motivo}):
   await client.rpc("responder_adicional_ot_erp",{p_id:d.id,p_orden:d.orden,p_aprobar:d.accion==="aprobar",p_lineas:d.accion==="aprobar"?ls.data:[],p_nombre:d.nombre??"",p_motivo:d.motivo});
 if(r.error||r.data!==d.id)return {error:r.error?.code==="22023"||r.error?.code==="42501"?r.error.message:"No se pudo confirmar. Verifica el historial."};
 redirect("/sistema/taller/adicionales/"+d.orden);
}

export async function convertirServicios(_prev:{error:string},form:FormData){
 const {client,profile}=await requireAccess();
 if(profile.rol!=="admin")notFound();
 const p=z.object({id:z.uuid(),orden:z.uuid(),decisiones:z.string().max(400000)}).safeParse(Object.fromEntries(form));
 if(!p.success)return {error:"Solicitud inválida."};
 let raw:unknown;try{raw=JSON.parse(p.data.decisiones);}catch{return {error:"Decisiones inválidas."};}
 const d=z.array(z.object({clave:z.string().min(1).max(80),estado:z.enum(["realizada","diferida"]),motivo:z.string().max(240).optional()})).min(1).max(2000).safeParse(raw);
 if(!d.success)return {error:"Confirma todas las líneas."};
 const r=await client.rpc("convertir_adicionales_ot_erp",{p_id:p.data.id,p_orden:p.data.orden,p_decisiones:d.data});
 const v=z.uuid().safeParse(r.data);
 if(r.error||!v.success)return {error:r.error?.code==="22023"||r.error?.code==="42501"?r.error.message:"No se confirmó el cierre; consulta el historial."};
 redirect("/sistema/ventas/"+v.data);
}

export async function gestionarEnlace(_prev:{error:string;enlace?:string},form:FormData){
 const {client,profile}=await requireAccess();
 if(!["admin","vendedor"].includes(profile.rol))notFound();
 const d=z.object({id:z.uuid(),orden:z.uuid(),accion:z.enum(["emitir","revocar"])}).safeParse(Object.fromEntries(form));
 if(!d.success)return {error:"Solicitud inválida."};
 if(d.data.accion==="revocar"){
  const r=await client.rpc("revocar_enlace_adicional_erp",{p_adicional:d.data.id,p_orden:d.data.orden});
  return {error:r.error?"No se pudo revocar el enlace.":"",enlace:undefined};
 }
 const origin=origenCliente(process.env.SEFTING_CLIENTE_ORIGIN);
 if(!origin||process.env.SEFTING_ENLACES_CLIENTE!=="1")return {error:"El dominio público de aprobaciones no está habilitado."};
 const {token,huella}=generarTokenCliente();
 const r=await client.rpc("emitir_enlace_adicional_erp",{p_adicional:d.data.id,p_orden:d.data.orden,p_huella:huella,p_horas:24});
 if(r.error)return {error:"No se pudo emitir el enlace."};
 return {error:"",enlace:origin+"/c/"+token};
}

export async function guardarRevisionEjecucion(_prev:{error:string},form:FormData){
 const {client}=await requireAccess(true);
 const p=z.object({id:z.uuid(),orden:z.uuid(),alcance:z.string().max(2000000),decisiones:z.string().max(800000)}).safeParse(Object.fromEntries(form));
 if(!p.success)return {error:"Revisión inválida."};
 let a:unknown,d:unknown;try{a=JSON.parse(p.data.alcance);d=JSON.parse(p.data.decisiones);}catch{return {error:"Revisión inválida."};}
 const alcance=alcanceConsolidado.safeParse(a),decisiones=decisionesRevision.safeParse(d);
 if(!alcance.success||!decisiones.success||alcance.data.orden!==p.data.orden)return {error:"Confirma cada línea autorizada."};
 const q=await client.rpc("registrar_revision_ejecucion_ot_erp",{p_id:p.data.id,p_orden:p.data.orden,p_alcance:alcance.data,p_decisiones:decisiones.data});
 if(q.error||q.data!==p.data.id)return {error:q.error?.code==="22023"||q.error?.code==="42501"?q.error.message:"No se confirmó la revisión; verifica el historial."};
 redirect("/sistema/taller/adicionales/"+p.data.orden+"#revisiones-ejecucion");
}
