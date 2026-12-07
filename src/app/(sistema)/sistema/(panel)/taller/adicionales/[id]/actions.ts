"use server";
import {z} from "zod";
import {requireAccess} from "@/lib/sistema/auth";
import {notFound,redirect} from "next/navigation";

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
