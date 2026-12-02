"use server";
import {z} from "zod";
import {redirect} from "next/navigation";
import {requireAccess} from "@/lib/sistema/auth";
const base="/sistema/facturacion";
const messages=["Datos de preparación inválidos","Documento receptor inválido","Orden inexistente","Orden cancelada","Ya existe una preparación activa","Cotización aprobada con detalle requerida","Caso tributario requiere conciliación","Importes no conciliados","Forma de pago o vencimiento inválidos","Completar datos fiscales del emisor","Solicitud reutilizada con datos distintos"];
export async function prepare(form:FormData){
 const {client}=await requireAccess();
 const p=z.object({solicitud:z.uuid(),orden:z.uuid(),tipo:z.enum(["01","03"]),doc_tipo:z.enum(["1","6"]),documento:z.string().trim().regex(/^\d{8,11}$/),nombre:z.string().trim().min(2).max(120),forma:z.enum(["contado","credito"]),pendiente:z.union([z.literal(""),z.string().regex(/^\d{1,10}(?:\.\d{1,2})?$/)]),vencimiento:z.union([z.literal(""),z.iso.date()])}).safeParse(Object.fromEntries(form));
 if(!p.success)redirect(base+"?error=Datos+inválidos");
 const v=p.data;
 const r=await client.rpc("preparar_cpe_erp",{p_solicitud:v.solicitud,p_orden:v.orden,p_tipo:v.tipo,p_doc_tipo:v.doc_tipo,p_documento:v.documento,p_nombre:v.nombre,p_forma:v.forma,p_pendiente:v.pendiente||"0",p_vencimiento:v.vencimiento||null});
 if(r.error)redirect(base+"?"+new URLSearchParams({error:messages.find(m=>r.error.message.includes(m))??"Preparación rechazada. Revisa datos y permisos.",orden:v.orden}));
 redirect(base+"/"+r.data);
}
export async function discard(form:FormData){
 const {client}=await requireAccess(true);
 const p=z.object({id:z.uuid(),motivo:z.string().trim().min(2).max(500)}).safeParse(Object.fromEntries(form));
 if(!p.success)redirect(base+"?error=Datos+inválidos");
 const r=await client.rpc("descartar_preparacion_cpe_erp",{p_id:p.data.id,p_motivo:p.data.motivo});
 redirect(base+"/"+p.data.id+(r.error?"?error=1":""));
}
