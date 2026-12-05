import { requireAccess } from "@/lib/sistema/auth";
import { filtrosCotizaciones } from "@/lib/sistema/cotizaciones";
import {
  errorExportacion,
  fechaLima,
  limiteExportacion,
  numero,
  respuestaXlsx,
} from "@/lib/sistema/exportar";

/** Cotizaciones con los filtros del listado (búsqueda, estado y fechas). */
export async function GET(req: Request) {
  const { client, profile } = await requireAccess();
  if (profile.rol === "mecanico") return new Response(null, { status: 404 });
  const f = filtrosCotizaciones(
    Object.fromEntries(new URL(req.url).searchParams),
  );
  if (f.rangoInvalido)
    return new Response("La fecha «desde» es posterior a «hasta».", {
      status: 400,
    });
  let q = client
    .from("resumen_cotizaciones_erp")
    .select(
      "codigo,version,cliente,placa,descripcion,creada,vence,subtotal,igv,total,estado,motivo_rechazo",
    );
  if (f.buscar) {
    q = /^COT-\d+$/i.test(f.buscar)
      ? q.ilike("codigo", f.buscar)
      : q.ilike("descripcion", "%" + f.buscar + "%");
  }
  if (f.estado === "rechazada") q = q.eq("estado", "rechazada");
  if (f.estado === "vigente") q = q.neq("estado", "rechazada");
  if (f.desde) q = q.gte("creada", f.desde + "T00:00:00-05:00");
  if (f.hasta) q = q.lt("creada", f.hastaExclusiva + "T00:00:00-05:00");
  const { data, error } = await q
    .order("creada", { ascending: f.orden === "asc" })
    .order("id", { ascending: true })
    .limit(limiteExportacion + 1);
  if (error) return errorExportacion();
  const filas = (data ?? []).map((c) => [
    c.codigo ?? "",
    numero(c.version),
    fechaLima(c.creada),
    c.vence ?? "",
    c.cliente ?? "",
    c.placa ?? "",
    c.descripcion ?? "",
    numero(c.subtotal),
    numero(c.igv),
    numero(c.total),
    c.estado ?? "",
    c.motivo_rechazo ?? "",
  ]);
  return respuestaXlsx(
    "cotizaciones",
    [
      {
        nombre: "Cotizaciones",
        filas: [
          [
            "Código",
            "Versión",
            "Fecha (Lima)",
            "Vence",
            "Cliente",
            "Placa",
            "Descripción",
            "Subtotal",
            "IGV",
            "Total",
            "Estado",
            "Motivo de rechazo",
          ],
          ...filas,
        ],
        anchos: [12, 8, 17, 12, 34, 10, 50, 12, 12, 12, 12, 30],
      },
    ],
    filas.length > limiteExportacion,
  );
}
