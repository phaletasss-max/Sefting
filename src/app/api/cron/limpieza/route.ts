import { adminClient } from "@/lib/sistema/admin";
import { autorizadoCron } from "@/lib/sistema/cpe/pendientes";
export const dynamic = "force-dynamic";
export const maxDuration = 30;
// PT-24.2: limpieza periódica de contadores técnicos (intentos de los enlaces del cliente).
// No borra registros del negocio. Requiere CRON_SECRET y la clave de servicio.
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
  const { data, error } = await db.rpc("limpiar_intentos_enlace_servicio");
  if (error)
    return Response.json({ error: "No se pudo limpiar" }, { status: 503 });
  return Response.json(
    { intentos_eliminados: data },
    { headers: { "Cache-Control": "no-store" } },
  );
}
