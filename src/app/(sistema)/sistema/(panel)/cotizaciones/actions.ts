"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
import type { ProductChoice } from "./types";
const idSchema = z.uuid();
const optionalId = z.union([z.uuid(),z.literal("")]);
const decimal = (n:number)=>z.string().regex(new RegExp("^\\d{1,8}(?:\\.\\d{1,"+n+"})?$"));
const line = z.object({producto_id:idSchema,cantidad:decimal(4).refine(v=>Number(v)>0),descuento_pct:decimal(2).refine(v=>Number(v)<=100)});
const schema = z.object({id:optionalId,visita_id:idSchema,padre_id:optionalId,descripcion:z.string().trim().min(2).max(1000),vigente_hasta:z.union([z.iso.date(),z.literal("")]),items:z.array(line).min(1).max(100)});
async function writer(){
 const access=await requireAccess();
 if(!["admin","vendedor"].includes(access.profile.rol)) redirect("/sistema");
 return access;
}
export async function findQuoteProducts(term:string):Promise<ProductChoice[]>{
 const {client}=await writer();
 const q=z.string().trim().min(2).max(80).safeParse(term);
 if(!q.success)return [];
 const r=await client.rpc("listar_catalogo_erp",{termino:q.data,clase:"",pagina:1});
 return ((r.data??[]) as (ProductChoice&{activo:boolean})[]).filter(p=>p.activo&&p.precio!==null).map(p=>({id:p.id,codigo:p.codigo,nombre:p.nombre,precio:p.precio,afecto_igv:p.afecto_igv}));
}
export async function saveQuote(form:FormData){
 const {client,profile}=await writer();
 const ids=form.getAll("producto_id"),qty=form.getAll("cantidad"),pct=form.getAll("descuento_pct");
 const p=schema.safeParse({...Object.fromEntries(form),items:ids.map((producto_id,index)=>({producto_id,cantidad:qty[index],descuento_pct:pct[index]}))});
 const rawId=idSchema.safeParse(form.get("id")),visit=idSchema.safeParse(form.get("visita_id")),parent=idSchema.safeParse(form.get("padre_id"));
 const back=rawId.success?"/sistema/cotizaciones/"+rawId.data+"/editar":"/sistema/cotizaciones/nueva?"+new URLSearchParams({visita:visit.success?visit.data:"",padre:parent.success?parent.data:""});
 const errorUrl=back+(back.includes("?")?"&":"?")+"error=1";
 if(!p.success||ids.length!==qty.length||ids.length!==pct.length)redirect(errorUrl);
 if(profile.rol==="vendedor"){
  const cfg=await client.from("configuracion_erp").select("max_descuento_vendedor").eq("clave","principal").single();
  if(cfg.error)redirect(errorUrl);
  // Above-limit discounts remain drafts pending explicit admin authorization.
  const limit=Math.min(Number(cfg.data.max_descuento_vendedor),Number(profile.max_descuento));
  const requiresAdmin=p.data.items.some(i=>Number(i.descuento_pct)>limit);
  const r=await client.rpc("guardar_cotizacion_erp",{p:{...p.data,requiere_admin:requiresAdmin}});
  if(r.error)redirect(errorUrl);
  redirect("/sistema/cotizaciones/"+r.data);
 }
 const r=await client.rpc("guardar_cotizacion_erp",{p:p.data});
 if(r.error)redirect(errorUrl);
 redirect("/sistema/cotizaciones/"+r.data);
}
export async function changeQuote(form:FormData){
 const {client,profile}=await writer();
 const p=z.object({id:idSchema,accion:z.enum(["autorizar_descuento","enviar","aprobar","rechazar","vencer"]),motivo:z.string().trim().max(500).optional()}).safeParse(Object.fromEntries(form));
 if(!p.success)redirect("/sistema/cotizaciones");
 const back="/sistema/cotizaciones/"+p.data.id;
 if(p.data.accion==="autorizar_descuento"&&profile.rol!=="admin")redirect(back+"?error=1");
 if(p.data.accion==="enviar"&&profile.rol==="vendedor"){
  const q=await client.from("cotizaciones").select("requiere_admin,descuento_autorizado_por").eq("id",p.data.id).single();
  if(q.error||(q.data.requiere_admin&&!q.data.descuento_autorizado_por))redirect(back+"?error=1");
 }
 const r=await client.rpc("estado_cotizacion_erp",{documento:p.data.id,accion:p.data.accion,motivo:p.data.motivo??""});
 redirect(back+(r.error?"?error=1":""));
}
export async function convertQuote(form:FormData){
 const {client}=await writer();
 const p=z.object({id:idSchema,mecanico:idSchema,instrucciones:z.string().trim().min(2).max(1000),garantia:z.coerce.number().int().min(0).max(3650)}).safeParse(Object.fromEntries(form));
 if(!p.success)redirect("/sistema/cotizaciones");
 const r=await client.rpc("convertir_cotizacion_orden",{documento:p.data.id,mecanico:p.data.mecanico,instrucciones:p.data.instrucciones,garantia:p.data.garantia});
 if(r.error)redirect("/sistema/cotizaciones/"+p.data.id+"?error=1");
 redirect("/sistema/taller/orden/"+r.data);
}

export async function annulQuote(form:FormData){
 const {client}=await requireAccess(true);
 const p=z.object({id:z.uuid(),motivo:z.string().trim().min(2).max(500)}).safeParse(Object.fromEntries(form));
 if(!p.success)redirect("/sistema/cotizaciones");
 const r=await client.rpc("anular_cotizacion_erp",{documento:p.data.id,motivo:p.data.motivo});
 redirect("/sistema/cotizaciones/"+p.data.id+(r.error?"?error=1":""));
}
