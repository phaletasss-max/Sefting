import {z} from "zod";
const correo=z.email().max(120).refine(s=>!/[\r\n,;<>]/.test(s));
export const correoValido=correo;
export const estadoCorreo=z.object({estado:z.enum(["reservado","aceptado","incierto"]),registrada:z.string(),resuelta:z.string().nullable()});
export function configCorreo(env:Record<string,string|undefined>){
 if(env.SEFTING_CORREO_HABILITADO!=="1")return null;
 const from=correo.safeParse(env.SEFTING_CORREO_FROM);
 const key=env.SEFTING_CORREO_API_KEY;
 if(!from.success||!key||!/^re_[A-Za-z0-9_-]{8,200}$/.test(key))return null;
 return {from:from.data,key};
}
export async function enviarPdfCotizacion(config:NonNullable<ReturnType<typeof configCorreo>>,d:{id:string;to:string;codigo:string;version:number;text:string;pdf:Uint8Array},transport:typeof fetch=fetch){
 const id=z.uuid().safeParse(d.id);
 if(!id.success||!correo.safeParse(d.to).success||!/^COT-\d+$/.test(d.codigo)||!Number.isSafeInteger(d.version)||d.version<1||
 !d.text.trim()||d.text.length>2000||d.pdf.length<5||d.pdf.length>5*1024*1024||Buffer.from(d.pdf.subarray(0,5)).toString()!=="%PDF-")return null;
 try{
  const res=await transport("https://api.resend.com/emails",{
    method:"POST",headers:{"Authorization":"Bearer "+config.key,"Content-Type":"application/json","Idempotency-Key":"sefting-cotizacion/"+id.data},
    redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000),
    body:JSON.stringify({from:config.from,to:[d.to],subject:d.codigo+" · versión "+d.version,text:d.text,
      attachments:[{filename:d.codigo+"-v"+d.version+".pdf",content:Buffer.from(d.pdf).toString("base64")}]})
  });
  if(!res.ok)return null;
  const p=z.object({id:z.uuid()}).safeParse(await res.json());
  return p.success?p.data.id:null;
 }catch{return null;}
}
