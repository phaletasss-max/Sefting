import { requireAccess } from "@/lib/sistema/auth";
import { filtroReporte } from "@/lib/sistema/reportes-ventas";
import { reporteMecanicos, reporteMecanicosCuadra, hojasMecanicos, renderMecanicos } from "@/lib/sistema/reportes-mecanicos";
import { respuestaXlsx } from "@/lib/sistema/exportar";

export async function GET(req:Request) {
  const {client}=await requireAccess(true);
  const p=new URL(req.url).searchParams;
  const f=filtroReporte(p.get("vista")??undefined,p.get("periodo")??undefined);
  const q=await client.rpc("reportes_ventas_mecanicos",{p_vista:f.vista,p_periodo:f.periodo});
  const r=reporteMecanicos.safeParse(q.data);
  const headers=new Headers({"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"});
  if(q.error||!r.success||!reporteMecanicosCuadra(r.data))return new Response("Reporte no disponible",{status:503,headers});
  const nombre="ventas-mecanicos-"+f.vista+"-"+f.periodo;
  if(p.get("formato")!=="pdf")return respuestaXlsx(nombre,hojasMecanicos(r.data));
  headers.set("Content-Type","application/pdf");
  headers.set("Content-Disposition",'attachment; filename="sefting-'+nombre+'.pdf"');
  return new Response(Buffer.from(await renderMecanicos(r.data)),{headers});
}
