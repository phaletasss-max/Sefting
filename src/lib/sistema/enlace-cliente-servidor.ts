import "server-only";
import {headers} from "next/headers";
import {adminClient} from "@/lib/sistema/admin";
import {huellaCliente,ipCliente,cotizacionPublica,ordenPublica,tokenCliente,origenCliente} from "./enlace-cliente";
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
