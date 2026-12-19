import {z} from "zod";
const correo=z.email().max(120).refine(s=>!/[\r\n,;<>]/.test(s));
export const correoValido=correo;
export const estadoCorreo=z.object({estado:z.enum(["reservado","aceptado","incierto"]),registrada:z.string(),resuelta:z.string().nullable()});
// SEFTING_CORREO_MODO=simulado: arma y verifica el envío sin llamar al proveedor ni reservarlo.
// SEFTING_CORREO_COPIA: buzón de archivo (el Gmail que designe el negocio) en copia oculta.
export type ConfigCorreo={modo:"resend";from:string;key:string;copia:string|null}|{modo:"simulado";from:string;key:null;copia:string|null};
export function configCorreo(env:Record<string,string|undefined>):ConfigCorreo|null{
 if(env.SEFTING_CORREO_HABILITADO!=="1")return null;
 const from=correo.safeParse(env.SEFTING_CORREO_FROM);
 if(!from.success)return null;
 let copia:string|null=null;
 if(env.SEFTING_CORREO_COPIA){
  const c=correo.safeParse(env.SEFTING_CORREO_COPIA);
  if(!c.success)return null;
  copia=c.data;
 }
 if(env.SEFTING_CORREO_MODO==="simulado")return {modo:"simulado",from:from.data,key:null,copia};
 const key=env.SEFTING_CORREO_API_KEY;
 if(!key||!/^re_[A-Za-z0-9_-]{8,200}$/.test(key))return null;
 return {modo:"resend",from:from.data,key,copia};
}
export async function enviarPdfCotizacion(config:ConfigCorreo,d:{id:string;to:string;codigo:string;version:number;text:string;pdf:Uint8Array},transport:typeof fetch=fetch){
 const id=z.uuid().safeParse(d.id);
 if(!id.success||!correo.safeParse(d.to).success||!/^COT-\d+$/.test(d.codigo)||!Number.isSafeInteger(d.version)||d.version<1||
 !d.text.trim()||d.text.length>2000||d.pdf.length<5||d.pdf.length>5*1024*1024||Buffer.from(d.pdf.subarray(0,5)).toString()!=="%PDF-")return null;
 if(config.modo!=="resend")return null;
 try{
  const res=await transport("https://api.resend.com/emails",{
    method:"POST",headers:{"Authorization":"Bearer "+config.key,"Content-Type":"application/json","Idempotency-Key":"sefting-cotizacion/"+id.data},
    redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000),
    body:JSON.stringify({from:config.from,to:[d.to],...(config.copia&&config.copia!==d.to?{bcc:[config.copia]}:{}),subject:d.codigo+" · versión "+d.version,text:d.text,
      attachments:[{filename:d.codigo+"-v"+d.version+".pdf",content:Buffer.from(d.pdf).toString("base64")}]})
  });
  if(!res.ok)return null;
  const p=z.object({id:z.uuid()}).safeParse(await res.json());
  return p.success?p.data.id:null;
 }catch{return null;}
}

// PT-26.3: comprobante aceptado (boleta o factura) al correo registrado del cliente.
export async function enviarPdfComprobante(config:ConfigCorreo,d:{id:string;to:string;numeracion:string;tipo:"boleta"|"factura";text:string;pdf:Uint8Array},transport:typeof fetch=fetch){
 const id=z.uuid().safeParse(d.id);
 if(!id.success||!correo.safeParse(d.to).success||!/^(?:[BF][A-Z0-9]{3}|E\d{3}|EB\d{2})-\d{1,8}$/.test(d.numeracion)||
 !d.text.trim()||d.text.length>2000||d.pdf.length<5||d.pdf.length>5*1024*1024||Buffer.from(d.pdf.subarray(0,5)).toString()!=="%PDF-")return null;
 if(config.modo!=="resend")return null;
 const nombre=d.tipo==="factura"?"Factura electrónica":"Boleta de venta electrónica";
 try{
  const res=await transport("https://api.resend.com/emails",{
    method:"POST",headers:{"Authorization":"Bearer "+config.key,"Content-Type":"application/json","Idempotency-Key":"sefting-comprobante/"+id.data},
    redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000),
    body:JSON.stringify({from:config.from,to:[d.to],...(config.copia&&config.copia!==d.to?{bcc:[config.copia]}:{}),subject:nombre+" "+d.numeracion,text:d.text,
      attachments:[{filename:d.numeracion+".pdf",content:Buffer.from(d.pdf).toString("base64")}]})
  });
  if(!res.ok)return null;
  const p=z.object({id:z.uuid()}).safeParse(await res.json());
  return p.success?p.data.id:null;
 }catch{return null;}
}
