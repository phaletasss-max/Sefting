/** Alerta opt-in: no incluye ruta, stack, mensaje, cliente, credenciales ni cuerpo de petición. */
import type {EventoError} from "./registro-errores.ts";
type Entorno=Readonly<Record<string,string|undefined>>;
export function destinoAlerta(env:Entorno){
 if(env.SEFTING_ALERTAS_ERRORES!=="1")return null;
 try{
  const u=new URL(env.SEFTING_ALERTAS_URL??"");
  if(u.protocol!=="https:"||u.username||u.password||u.port||u.hash||
   !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(u.hostname)||
   /\.(?:local|internal)$/i.test(u.hostname))return null;
  return u.href;
 }catch{return null;}
}
let ultimoIntento:number|null=null;
export async function notificarErrorServidor(evento:EventoError,env:Entorno=process.env,transporte:typeof fetch=fetch,ahora=Date.now()){
 const url=destinoAlerta(env);
 if(!url)return "deshabilitado" as const;
 // Limitación por proceso, no global. Un endpoint externo puede deduplicar adicionalmente.
 if(ultimoIntento!==null&&ahora-ultimoIntento<60000)return "limitado" as const;
 ultimoIntento=ahora;
 try{
  const entorno=env.VERCEL_ENV==="production"?"production":env.VERCEL_ENV==="preview"?"preview":"development";
  const r=await transporte(url,{method:"POST",redirect:"error",cache:"no-store",credentials:"omit",
   headers:{"Content-Type":"application/json"},
   body:JSON.stringify({evento:"sefting-error",entorno,nivel:evento.nivel}),
   signal:AbortSignal.timeout(2500)});
  return r.ok?"recibido" as const:"fallido" as const;
 }catch{return "fallido" as const;}
}
