// Provider sandbox adapter. This module never reads production credentials or enables production.
export function demoConfig(env:Readonly<Record<string,string|undefined>>){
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

export type DemoFileKind="pdf"|"xml"|"cdr";
export const demoFileSpecs={pdf:{field:"enlace_del_pdf",mime:"application/pdf",extension:"pdf"},xml:{field:"enlace_del_xml",mime:"application/xml",extension:"xml"},cdr:{field:"enlace_del_cdr",mime:"application/zip",extension:"zip"}} as const;
const maxFile=8*1024*1024;
export function matchingDemoAcceptance(payload:Json,body:Json,status:number){
 return status>=200&&status<300&&body.aceptada_por_sunat===true&&String(body.sunat_responsecode)==="0"&&String(body.tipo_de_comprobante)===String(payload.tipo_de_comprobante)&&body.serie===payload.serie&&String(body.numero)===String(payload.numero);
}
export function demoArtifactUrl(endpoint:string,link:unknown){
 if(typeof link!=="string"||link.length>2048)return null;
 try{
  const base=new URL(endpoint),u=new URL(link);
  const prefix=base.pathname.replace(/\/$/,"")+"/";
  if(u.origin!==base.origin||u.protocol!=="https:"||u.username||u.password||u.hash||!u.pathname.startsWith(prefix)||u.pathname.includes("%"))return null;
  return u.href;
 }catch{return null;}
}
export async function fetchDemoArtifact(config:NonNullable<ReturnType<typeof demoConfig>>,kind:DemoFileKind,link:unknown,transport:typeof fetch=fetch){
 const url=demoArtifactUrl(config.endpoint,link);if(!url)return null;
 try{
  const response=await transport(url,{headers:{Authorization:'Token token="'+config.token+'"'},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});
  if(!response.ok||!response.body||Number(response.headers.get("content-length")??0)>maxFile)return null;
  const reader=response.body.getReader();const chunks:Uint8Array[]=[];let size=0;
  try{for(;;){const result=await reader.read();if(result.done)break;size+=result.value.byteLength;if(size>maxFile){await reader.cancel();return null;}chunks.push(result.value);}}finally{reader.releaseLock();}
  const bytes=Buffer.concat(chunks);if(!bytes.length)return null;
  const head=bytes.subarray(0,1024).toString("utf8").replace(/^\uFEFF/,"").trimStart();
  if(kind==="pdf"&&!bytes.subarray(0,5).equals(Buffer.from("%PDF-")))return null;
  if(kind==="xml"&&(!head.startsWith("<?xml")&&!/^<(?:[\w-]+:)?Invoice(?:\s|>)/.test(head)||/<!DOCTYPE/i.test(bytes.toString("utf8"))))return null;
  if(kind==="cdr"&&!(bytes[0]===0x50&&bytes[1]===0x4b&&bytes[2]===3&&bytes[3]===4))return null;
  return {bytes,mime:demoFileSpecs[kind].mime,extension:demoFileSpecs[kind].extension};
 }catch{return null;}
}
