import { requireAccess } from "@/lib/sistema/auth";
import { anioActualLima, anioElegido } from "@/lib/sistema/dashboard";
import { consultarSeguimiento } from "@/lib/sistema/consulta-seguimiento-cotizaciones";
import {
  filtrosSeguimiento,
  hojaSeguimiento,
} from "@/lib/sistema/seguimiento-cotizaciones";
import { crearXlsx } from "@/lib/sistema/xlsx";
export async function GET(req: Request) {
  const { client, profile } = await requireAccess();
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  if (!["admin", "vendedor", "caja"].includes(profile.rol))
    return new Response(null, { status: 404, headers });
  const p = new URL(req.url).searchParams,
    anio = anioElegido(p.get("anio") ?? undefined, anioActualLima());
  const f = filtrosSeguimiento(
    anio,
    p.get("mesCotizacion"),
    p.get("vendedorCotizacion"),
  );
  const r = await consultarSeguimiento(client, f);
  if (!r)
    return new Response("Seguimiento no disponible.", { status: 503, headers });
  headers.set(
    "Content-Type",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  );
  headers.set(
    "Content-Disposition",
    'attachment; filename="cotizaciones-' + f.inicio.slice(0, 7) + '.xlsx"',
  );
  return new Response(crearXlsx([hojaSeguimiento(f, r.filas, r.vendedores)]), {
    headers,
  });
}
