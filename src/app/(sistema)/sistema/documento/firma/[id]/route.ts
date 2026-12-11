import {z} from "zod";
import {requireAccess} from "@/lib/sistema/auth";
import {archivoFirma,huella} from "@/lib/sistema/archivo-version-firma";
export async function GET(_req:Request,{params}:{params:Promise<{id:string}>}){
 const id=z.uuid().safeParse((await params).id);
 const {client,profile}=await requireAccess();
 if(!id.success||!["admin","vendedor","caja"].includes(profile.rol))return new Response(null,{status:404});
 const q=await client.rpc("archivo_version_firma_erp",{p_firma:id.data,p_contenido:true});
 const p=archivoFirma.safeParse(q.data);
 if(q.error||!p.success||p.data.firma!==id.data||!p.data.pdf)return new Response(null,{status:404});
 // Una firma anulada conserva su archivo, pero no se entrega como documento vigente.
 if(p.data.anulada)return new Response("Firma anulada; copia conservada para auditoría. No es documento vigente.",{status:409});
 const bytes=Buffer.from(p.data.pdf,"base64");
 if(bytes.length!==p.data.bytes||huella(bytes)!==p.data.sha256||bytes.subarray(0,5).toString()!=="%PDF-")return new Response("Integridad de archivo inválida",{status:409});
 return new Response(bytes,{headers:{"Content-Type":"application/pdf","Content-Disposition":'attachment; filename="copia-historica-'+id.data+'.pdf"',"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
}
