import { requireAccess } from "@/lib/sistema/auth";
import { periodoActualLima, periodoElegido } from "@/lib/sistema/regimen";
import { reporteInventario, hojasInventario, renderInventario } from "@/lib/sistema/reportes-inventario";
import { respuestaXlsx } from "@/lib/sistema/exportar";
export async function GET(req:Request) {
  const {client}=await requireAccess(true);
  const p=new URL(req.url).searchParams;
  const periodo=periodoElegido(p.get("periodo")??undefined,periodoActualLima());
  const q=await client.rpc("reportes_inventario_gerencia",{p_periodo:periodo});
  const r=reporteInventario.safeParse(q.data);
  const headers=new Headers({"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"});
  if(q.error||!r.success)return new Response("Reporte no disponible",{status:503,headers});
  if(p.get("formato")!=="pdf")return respuestaXlsx("gerencia-inventario-"+periodo,hojasInventario(r.data));
  headers.set("Content-Type","application/pdf");
  headers.set("Content-Disposition",'attachment; filename="sefting-inventario-'+periodo+'.pdf"');
  return new Response(Buffer.from(await renderInventario(r.data)),{headers});
}
