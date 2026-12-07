import "server-only";
import {headers} from "next/headers";
import {adminClient} from "@/lib/sistema/admin";
import {huellaCliente,ipCliente,cotizacionPublica,ordenPublica,documentosOrdenPublica,tokenCliente,origenCliente} from "./enlace-cliente";
import {datosActaVisita} from "./actas";
import {siteSurface} from "./surface";

export async function contextoPublico(token:string){
 if(siteSurface(process.env.SEFTING_MODO_SITIO)!=="landing"||process.env.SEFTING_ENLACES_CLIENTE!=="1"||!tokenCliente.safeParse(token).success)return null;
 const h=await headers();
 const ip=ipCliente(h,process.env.VERCEL==="1");
 const client=adminClient();
 const origin=origenCliente(process.env.SEFTING_CLIENTE_ORIGIN);
 if(!ip||!client||!origin||h.get("host")!==new URL(origin).host)return null;
 return {client,ip,huella:huellaCliente(token),agente:(h.get("user-agent")??"").slice(0,512),origin};
}
export async function leerCotizacionCliente(token:string){
 const ctx=await contextoPublico(token);
 if(!ctx)return null;
 const r=await ctx.client.rpc("ver_cotizacion_publica",{p_huella:ctx.huella,p_ip:ctx.ip}).abortSignal(AbortSignal.timeout(5000));
 const d=cotizacionPublica.safeParse(r.data);
 return !r.error&&d.success?d.data:null;
}
export async function leerOrdenCliente(token:string){
 const ctx=await contextoPublico(token);
 if(!ctx)return null;
 const r=await ctx.client.rpc("ver_orden_publica",{p_huella:ctx.huella,p_ip:ctx.ip}).abortSignal(AbortSignal.timeout(5000));
 const d=ordenPublica.safeParse(r.data);
 return !r.error&&d.success?d.data:null;
}
// PT-25.2 · Fotos autorizadas, cotizaciones y actas del portal. Las fotos se leen del bucket
// privado con service_role y se entregan reducidas dentro de la página (sin URL de Storage).
export async function leerDocumentosCliente(token:string){
 const ctx=await contextoPublico(token);
 if(!ctx)return null;
 const r=await ctx.client.rpc("documentos_orden_publica",{p_huella:ctx.huella,p_ip:ctx.ip}).abortSignal(AbortSignal.timeout(5000));
 const d=documentosOrdenPublica.safeParse(r.data);
 if(r.error||!d.success)return null;
 const {default:sharp}=await import("sharp");
 const fotos=await Promise.all(d.data.fotos.map(async f=>{
  try{
   const b=await ctx.client.storage.from("evidencias").download(f.ruta);
   if(b.error||!b.data)return null;
   const jpg=await sharp(Buffer.from(await b.data.arrayBuffer()),{limitInputPixels:30_000_000})
    .resize({width:900,height:900,fit:"inside",withoutEnlargement:true}).jpeg({quality:70}).toBuffer();
   return {momento:f.momento,tipo:f.tipo,registrada:f.registrada,src:"data:image/jpeg;base64,"+jpg.toString("base64")};
  }catch{return null;}
 }));
 return {fotos:fotos.filter(f=>f!==null),cotizaciones:d.data.cotizaciones,actas:d.data.actas};
}
export async function leerActaCliente(token:string,tipo:"ingreso"|"salida"){
 const ctx=await contextoPublico(token);
 if(!ctx)return null;
 const r=await ctx.client.rpc("acta_orden_publica",{p_huella:ctx.huella,p_ip:ctx.ip,p_tipo:tipo}).abortSignal(AbortSignal.timeout(5000));
 if(r.error||!r.data)return null;
 const {piezas_retiradas,...resto}=r.data as Record<string,unknown>;
 const d=datosActaVisita.safeParse(piezas_retiradas==null?resto:{...resto,piezas_retiradas});
 return d.success&&d.data.actas.some(a=>a.tipo===tipo)?d.data:null;
}
