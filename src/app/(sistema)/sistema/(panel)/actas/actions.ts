"use server";
import {z} from "zod";
import {redirect} from "next/navigation";
import {requireAccess} from "@/lib/sistema/auth";
const state=z.enum(["conforme","observado","no_aplica"]);
async function writer(){
 const a=await requireAccess();
 if(!["admin","vendedor"].includes(a.profile.rol))redirect("/sistema");
 return a;
}
export async function saveAct(form:FormData){
 const {client}=await writer();
 const p=z.object({id:z.uuid(),condicion:z.string().trim().min(2).max(2000),firmante:z.string().trim().min(2).max(120),carroceria:state,interior:state,accesorios:state,documentacion:state}).safeParse(Object.fromEntries(form));
 if(!p.success)redirect("/sistema/actas?error=1");
 const {id,condicion,firmante,...checklist}=p.data;
 const r=await client.rpc("guardar_acta_erp",{documento:id,p:{condicion,firmante,checklist,conformidad:form.has("conformidad")}});
 redirect("/sistema/actas/"+id+(r.error?"?error=1":""));
}
export async function closeAct(form:FormData){
 const {client}=await writer();
 const id=z.uuid().safeParse(form.get("id"));if(!id.success)redirect("/sistema/actas");
 const r=await client.rpc("cerrar_acta_erp",{documento:id.data});
 redirect("/sistema/actas/"+id.data+(r.error?"?error=1":""));
}
export async function uploadEvidence(form:FormData){
 const {client}=await writer();
 const id=z.uuid().safeParse(form.get("id")),kind=z.enum(["foto","firma"]).safeParse(form.get("clase"));
 if(!id.success)redirect("/sistema/actas");
 const back="/sistema/actas/"+id.data;
 const f=form.get("archivo");
 if(!kind.success||!(f instanceof File)||f.size<1||f.size>3145728||!["image/jpeg","image/png","image/webp"].includes(f.type))redirect(back+"?error=1");
 const b=new Uint8Array(await f.arrayBuffer());
 const jpeg=b.length>=3&&b[0]===255&&b[1]===216&&b[2]===255;
 const png=b.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v);
 const webp=b.length>=12&&String.fromCharCode(...b.slice(0,4))==="RIFF"&&String.fromCharCode(...b.slice(8,12))==="WEBP";
 if(!(f.type==="image/jpeg"&&jpeg||f.type==="image/png"&&png||f.type==="image/webp"&&webp))redirect(back+"?error=1");
 const reservation=await client.rpc("reservar_evidencia_acta",{documento:id.data,p_clase:kind.data,p_mime:f.type,p_bytes:f.size});
 if(reservation.error||typeof reservation.data!=="string")redirect(back+"?error=1");
 const upload=await client.storage.from("actas-privadas").upload(reservation.data,b,{contentType:f.type,upsert:false,cacheControl:"0"});
 const confirmation=await client.rpc("confirmar_evidencia_acta",{ruta:reservation.data,exito:!upload.error});
 redirect(back+(upload.error||confirmation.error?"?error=1":""));
}
