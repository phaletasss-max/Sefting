"use server";
import {z} from "zod";
import {requireAccess} from "@/lib/sistema/auth";
import {adminClient} from "@/lib/sistema/admin";
import {versionesFirmaActa} from "@/lib/sistema/versiones-firma-acta";
import {reconstruirVersionFirma,archivoFirma} from "@/lib/sistema/archivo-version-firma";
import {revalidatePath} from "next/cache";
export async function archivarFirma(_prev:{mensaje:string},form:FormData){
 const {client,profile}=await requireAccess(true);
 const d=z.object({firma:z.uuid(),visita:z.uuid(),tipo:z.enum(["ingreso","salida"]),confirmar:z.literal("si")}).safeParse(Object.fromEntries(form));
 if(!d.success)return {mensaje:"Confirma la reconstrucción histórica."};
 const servicio=adminClient();if(!servicio)return {mensaje:"Archivo privado no configurado."};
 const [hist,arch]=await Promise.all([client.rpc("versiones_firma_acta_erp",{p_visita:d.data.visita,p_tipo:d.data.tipo}),client.rpc("archivo_version_firma_erp",{p_firma:d.data.firma,p_contenido:false})]);
 if(hist.error||arch.error)return {mensaje:"No se pudo verificar el contexto."};
 const p=versionesFirmaActa.safeParse(hist.data);
 const v=p.success?p.data.find(x=>x.firma_id===d.data.firma&&x.contexto.visita.id===d.data.visita&&x.contexto.actas[0].tipo===d.data.tipo):undefined;
 if(!v||v.anulada)return {mensaje:"Versión no disponible o anulada."};
 if(archivoFirma.safeParse(arch.data).success)return {mensaje:"Ya existe una copia archivada."};
 try{
  const copia=await reconstruirVersionFirma(v,async ruta=>{
   const q=await client.storage.from("evidencias").download(ruta);
   return q.error||!q.data?null:new Uint8Array(await q.data.arrayBuffer());
  },new Date());
  const q=await servicio.rpc("archivar_version_firma_servicio",{p_firma:v.firma_id,p_actor:profile.id,p_pdf:Buffer.from(copia.pdf).toString("base64"),p_sha256:copia.sha256,p_manifiesto:copia.manifiesto});
  if(q.error||q.data!==copia.sha256)return {mensaje:"No se archivó la copia. Verifica el historial antes de repetir."};
 }catch{return {mensaje:"No se pudo reconstruir íntegramente la evidencia. No se archivó ningún PDF."};}
 revalidatePath("/sistema/taller/visita/"+d.data.visita);
 return {mensaje:"Copia histórica archivada. No equivale al PDF original firmado."};
}
