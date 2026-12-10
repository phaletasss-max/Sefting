import { adminClient } from "@/lib/sistema/admin";
import { leerConfigCpe } from "@/lib/sistema/cpe/config";
import { autorizadoCron, pendientesFiscales, consultarPendiente } from "@/lib/sistema/cpe/pendientes";
export const dynamic = "force-dynamic";
export const maxDuration = 30;
export async function GET(req: Request) {
  if (!autorizadoCron(req.headers.get("authorization"),process.env.CRON_SECRET))
    return Response.json({error:"No autorizado"},{status:401});
  if (process.env.CPE_CONSULTA_AUTOMATICA !== "1")
    return Response.json({estado:"deshabilitado"});
  const e=leerConfigCpe();
  const db=adminClient();
  if (!e.listo || e.config.proveedor !== "pse" || !db)
    return Response.json({error:"Conexión fiscal no disponible"},{status:503});
  const l=await db.rpc("pendientes_fiscales_servicio",{p_ambiente:e.config.ambiente});
  const filas=pendientesFiscales.safeParse(l.data);
  if (l.error || !filas.success) return Response.json({error:"No se pudo consultar la cola"},{status:503});
  const resultados=await Promise.all(filas.data.map(async cpe=>{
    try {
      const r=await consultarPendiente(e.config,cpe);
      const q=await db.rpc(cpe.tipo==="nota_credito"?"registrar_respuesta_nota_credito":"registrar_respuesta_cpe",{
        p_id:cpe.id,p_estado:r.estado,p_codigo:r.codigo,p_mensaje:r.mensaje,p_hash:r.hash,
        p_pdf:r.pdf,p_xml:r.xml,p_cdr:r.cdr,p_proveedor:"pse",
      });
      return q.error?"error":q.data===true?r.estado:"sin_cambio";
    } catch {return "error";}
  }));
  return Response.json({consultados:resultados.length,resultados},{status:resultados.includes("error")?503:200,headers:{"Cache-Control":"no-store"}});
}
