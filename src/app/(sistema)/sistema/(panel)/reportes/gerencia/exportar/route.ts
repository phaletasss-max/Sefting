import { requireAccess } from "@/lib/sistema/auth";
import { filtroReporte, reporteVentas, hojasReporteVentas } from "@/lib/sistema/reportes-ventas";
import { renderReporteVentas } from "@/lib/sistema/reportes-ventas-pdf";
import { respuestaXlsx } from "@/lib/sistema/exportar";

export async function GET(request: Request) {
  const { client } = await requireAccess(true);
  const params = new URL(request.url).searchParams;
  const f = filtroReporte(params.get("vista") ?? undefined, params.get("periodo") ?? undefined);
  const { data, error } = await client.rpc("reportes_ventas_gerencia", {
    p_vista: f.vista, p_periodo: f.periodo,
  });
  const r = reporteVentas.safeParse(data);
  const headers = new Headers({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
  if (error || !r.success)
    return new Response("No se pudo preparar el reporte.", { status: 503, headers });
  const archivo = `gerencia-ventas-${f.vista}-${f.periodo}`;
  if (params.get("formato") !== "pdf") return respuestaXlsx(archivo, hojasReporteVentas(r.data));
  const pdf = await renderReporteVentas(r.data);
  headers.set("Content-Type", "application/pdf");
  headers.set("Content-Disposition", `attachment; filename="sefting-${archivo}.pdf"`);
  return new Response(Buffer.from(pdf), { headers });
}
