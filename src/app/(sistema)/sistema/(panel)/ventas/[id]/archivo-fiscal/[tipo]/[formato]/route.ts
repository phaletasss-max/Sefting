import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { bucketFiscal, tipoFiscal, formatoFiscal, rutaFiscal, claseArchivoFiscal, maxArchivoFiscal } from "@/lib/sistema/cpe/archivo-fiscal";

export async function GET(_req: Request, {params}: {params:Promise<{id:string;tipo:string;formato:string}>}) {
  const {client,profile}=await requireAccess();
  const d=z.object({id:z.uuid(),tipo:tipoFiscal,formato:formatoFiscal}).safeParse(await params);
  const headers=new Headers({"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"});
  if (!d.success || !["admin","caja"].includes(profile.rol)) return new Response(null,{status:404,headers});
  const {id,tipo,formato}=d.data;
  const r=await client.from(tipo==="cpe"?"cpe_ventas_erp":"notas_credito_erp")
    .select("id,estado,proveedor,serie,numero").eq("venta_id",id).maybeSingle();
  if (r.error || !r.data || r.data.estado!=="aceptado" || !["pse","manual"].includes(r.data.proveedor))
    return new Response(null,{status:404,headers});
  const archivo=await client.storage.from(bucketFiscal).download(rutaFiscal(tipo,r.data.id,formato));
  if (archivo.error || !archivo.data || archivo.data.size>maxArchivoFiscal)
    return new Response("Archivo no disponible. Solicita que administración lo archive.",{status:404,headers});
  const bytes=new Uint8Array(await archivo.data.arrayBuffer());
  const clase=claseArchivoFiscal(bytes,formato);
  if (!clase) return new Response("Formato no válido.",{status:422,headers});
  const nombre=(r.data.serie+"-"+r.data.numero).replace(/[^A-Z0-9-]/g,"");
  headers.set("Content-Disposition",`attachment; filename="${nombre}-${formato}.${clase.extension}"`);
  headers.set("Content-Type",clase.mime);
  return new Response(bytes,{headers});
}
