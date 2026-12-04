import { requireAccess } from "@/lib/sistema/auth";
import {
  anioActualLima,
  anioElegido,
  hojasDashboard,
  resumenDashboard,
} from "@/lib/sistema/dashboard";
import { crearXlsx } from "@/lib/sistema/xlsx";

/** Descarga en Excel la vista general del dashboard (vista y año elegidos). */
export async function GET(request: Request) {
  const { client, profile } = await requireAccess();
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  if (profile.rol !== "admin" && profile.rol !== "caja")
    return new Response(null, { status: 404, headers });

  const parametros = new URL(request.url).searchParams;
  const vista = parametros.get("vista") === "ruc" ? "ruc" : "demo";
  const anio = anioElegido(
    parametros.get("anio") ?? undefined,
    anioActualLima(),
  );
  const { data, error } = await client.rpc("dashboard_erp", {
    p_vista: vista,
    p_anio: anio,
  });
  const datos = resumenDashboard.safeParse(data);
  if (error || !datos.success)
    return new Response("No se pudo preparar el resumen.", {
      status: 503,
      headers,
    });

  headers.set(
    "Content-Type",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  );
  headers.set(
    "Content-Disposition",
    `attachment; filename="sefting-dashboard-${vista}-${anio}.xlsx"`,
  );
  return new Response(crearXlsx(hojasDashboard(datos.data)), { headers });
}
