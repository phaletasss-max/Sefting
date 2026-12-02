"use server";
import {z} from "zod";
import {redirect} from "next/navigation";
import {requireAccess} from "@/lib/sistema/auth";
import {createClient} from "@supabase/supabase-js";
import {createHash} from "node:crypto";
import {demoConfig,requestDemo,queryPayload,matchingDemoAcceptance,fetchDemoArtifact,demoFileSpecs,type DemoFileKind} from "@/lib/sistema/cpe-demo";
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

export async function emitDemo(form:FormData){
 const {client}=await requireAccess(true);
 const p=z.object({id:z.uuid(),confirmacion:z.literal("EMITIR DEMO"),operacion:z.enum(["emitir","consultar"])}).safeParse(Object.fromEntries(form));
 if(!p.success)redirect(base+"?error=Confirmación+demo+requerida");
 const target=base+"/"+p.data.id;
 const config=demoConfig(process.env);
 if(!config)redirect(target+"?error=demo_config");
 const d=await client.from("preparaciones_cpe").select("id,tipo,emisor_ruc,receptor_documento").eq("id",p.data.id).maybeSingle();
 if(d.error||!d.data||d.data.emisor_ruc!==config.ruc||!config.allowed.includes(d.data.receptor_documento))redirect(target+"?error=demo_datos");
 let id:string,payload:Record<string,unknown>;
 if(p.data.operacion==="emitir"){
  const r=await client.rpc("reservar_emision_demo_erp",{p_preparacion:p.data.id,p_serie:d.data.tipo==="01"?config.invoice:config.receipt,p_ruc:config.ruc});
  if(r.error||!r.data)redirect(target+"?error=demo_reserva");
  if(!r.data.nueva)redirect(target+"?error=demo_duplicado");
  id=r.data.id;payload=r.data.payload;
 }else{
  const r=await client.from("emisiones_cpe_demo").select("id,payload").eq("preparacion_id",p.data.id).maybeSingle();
  if(r.error||!r.data)redirect(target+"?error=demo_reserva");
  id=r.data.id;payload=queryPayload(r.data.payload);
 }
 const service=createClient(config.database,config.service,{auth:{persistSession:false,autoRefreshToken:false}});
 const response=await requestDemo(config,payload);
 const saved=await service.rpc("registrar_respuesta_cpe_demo_erp",{p_emision:id,p_operacion:payload.operacion,p_http:response.status,p_respuesta:response.body});
 if(saved.error)redirect(target+"?error=demo_persistencia");
 if(matchingDemoAcceptance(payload,response.body,response.status)){
  const existing=await client.from("archivos_cpe_demo").select("clase").eq("emision_id",id);
  const recorded=new Set((existing.data??[]).map(x=>x.clase));
  const result=await Promise.all((Object.keys(demoFileSpecs) as DemoFileKind[]).filter(k=>!recorded.has(k)).map(async kind=>{
   const file=await fetchDemoArtifact(config,kind,response.body[demoFileSpecs[kind].field]);
   if(!file)return false;
   const hash=createHash("sha256").update(file.bytes).digest("hex");
   const object=id+"/"+kind+"-"+hash+"."+file.extension;
   const bucket=service.storage.from("cpe-demo-privado");
   const uploaded=await bucket.upload(object,file.bytes,{contentType:file.mime,upsert:false});
   if(uploaded.error){
    const old=await bucket.download(object);
    if(old.error||!old.data||old.data.size!==file.bytes.length||createHash("sha256").update(Buffer.from(await old.data.arrayBuffer())).digest("hex")!==hash)return false;
   }
   const r=await service.rpc("registrar_archivo_cpe_demo_erp",{p_emision:id,p_clase:kind,p_sha256:hash,p_bytes:file.bytes.length});
   return !r.error;
  }));
  if(existing.error||result.some(x=>!x))redirect(target+"?demo=archivos_pendientes");
 }
 redirect(target+"?demo=1");
}
