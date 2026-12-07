import { requireAccess } from "@/lib/sistema/auth";
import { respuestaXlsx } from "@/lib/sistema/exportar";
import { hojasCxp, renderCxp, reporteCxp, reporteCxpCuadra } from "@/lib/sistema/reportes-finanzas";

export async function GET(req: Request) {
  const { client, profile } = await requireAccess();
  const headers = new Headers({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
  if (!["admin","caja"].includes(profile.rol))
    return new Response(null,{status:404,headers});
  const p = new URL(req.url).searchParams;
  const estado = p.get("estado") === "todas" ? "todas" : "pendientes";
  const q = await client.rpc("reporte_cxp_erp",{p_estado:estado});
  const r = reporteCxp.safeParse(q.data);
  if (q.error || !r.success || !reporteCxpCuadra(r.data))
    return new Response("No se pudo verificar el reporte.",{status:503,headers});
  const nombre = "cuentas-por-pagar-" + estado;
  if (p.get("formato") !== "pdf") return respuestaXlsx(nombre,hojasCxp(r.data));
  headers.set("Content-Type","application/pdf");
  headers.set("Content-Disposition",'attachment; filename="sefting-' + nombre + '.pdf"');
  return new Response(Buffer.from(await renderCxp(r.data)),{headers});
}
