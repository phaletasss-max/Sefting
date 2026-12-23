import { adminClient } from "@/lib/sistema/admin";
import { configCorreo } from "@/lib/sistema/correo-cotizacion";
import { autorizadoCron } from "@/lib/sistema/cpe/pendientes";
import { enviarReportesPendientes } from "@/lib/sistema/reportes-programados";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** PT-35.4: envía los reportes que tocan hoy. Sin la migración o sin correo, no hace nada. */
export async function GET(req: Request) {
  if (
    !autorizadoCron(req.headers.get("authorization"), process.env.CRON_SECRET)
  )
    return Response.json({ error: "No autorizado" }, { status: 401 });
  const db = adminClient();
  if (!db)
    return Response.json(
      { error: "Falta la clave de servicio" },
      { status: 503 },
    );
  const r = await enviarReportesPendientes(db, configCorreo(process.env));
  return Response.json(r, {
    status: r.estado === "error" ? 503 : 200,
    headers: { "Cache-Control": "no-store" },
  });
}
