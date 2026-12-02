// Provider sandbox adapter. This module never reads production credentials or enables production.
export function demoConfig(env:NodeJS.ProcessEnv){
 const endpoint=env.CPE_DEMO_URL,token=env.CPE_DEMO_TOKEN,ruc=env.CPE_DEMO_RUC,invoice=env.CPE_DEMO_SERIE_FACTURA,receipt=env.CPE_DEMO_SERIE_BOLETA;
 const database=env.NEXT_PUBLIC_SUPABASE_URL,service=env.SUPABASE_SERVICE_ROLE_KEY,allowed=env.CPE_DEMO_RECEPTOR_DOCUMENTOS?.split(",").map(x=>x.trim()).filter(Boolean)??[];
 if(env.CPE_MODO!=="demo"||env.VERCEL_ENV==="production"||!endpoint||!token||!ruc||!invoice||!receipt||!database||!service||env.CPE_DEMO_SUPABASE_URL!==database||!allowed.length)return null;
 try{
  const u=new URL(endpoint);
  if(u.protocol!=="https:"||u.hostname!=="api.pse.pe"||u.port||u.username||u.password||u.search||u.hash||!/^\/api\/v1\/[a-zA-Z0-9-]+\/?$/.test(u.pathname))return null;
  if(!/^\d{11}$/.test(ruc)||!/^F[A-Z0-9]{3}$/.test(invoice)||!/^B[A-Z0-9]{3}$/.test(receipt)||!/^[A-Za-z0-9._-]+$/.test(token)||allowed.some(x=>!/^\d{8}(?:\d{3})?$/.test(x)))return null;
  return {endpoint:u.href,token,ruc,invoice,receipt,database,service,allowed};
 }catch{return null;}
}
type Json=Record<string,unknown>;
export async function requestDemo(config:NonNullable<ReturnType<typeof demoConfig>>,payload:Json,transport:typeof fetch=fetch):Promise<{status:number;body:Json}>{
 try{
  const response=await transport(config.endpoint,{method:"POST",headers:{Authorization:'Token token="'+config.token+'"',"Content-Type":"application/json"},body:JSON.stringify(payload),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(20000)});
  const raw=await response.text();
  if(raw.length>60000)return {status:response.status,body:{error:"Respuesta demasiado extensa; consultar proveedor"}};
  try{const body:unknown=JSON.parse(raw);if(body&&typeof body==="object"&&!Array.isArray(body))return {status:response.status,body:body as Json};}catch{/* Do not persist arbitrary HTML or secrets. */}
  return {status:response.status,body:{error:"Respuesta no JSON; consultar proveedor"}};
 }catch{return {status:0,body:{error:"Resultado de red incierto; consultar, no reenviar"}};}
}
export function queryPayload(payload:Json){
 return {operacion:"consultar_comprobante",tipo_de_comprobante:payload.tipo_de_comprobante,serie:payload.serie,numero:payload.numero};
}
