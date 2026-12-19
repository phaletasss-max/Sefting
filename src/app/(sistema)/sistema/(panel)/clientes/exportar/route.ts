import { requireAccess } from "@/lib/sistema/auth";
import { aplicarBusqueda, textoCliente } from "@/lib/sistema/busqueda";
import {
  errorExportacion,
  limiteExportacion,
  respuestaXlsx,
} from "@/lib/sistema/exportar";

/** Clientes con los mismos filtros del listado. */
export async function GET(req: Request) {
  const { client, profile } = await requireAccess();
  if (profile.rol === "mecanico") return new Response(null, { status: 404 });
  const params = new URL(req.url).searchParams;
  const corto = (k: string) => (params.get(k) ?? "").trim().slice(0, 80);
  const etiqueta = corto("etiqueta").toLowerCase();
  const estado = corto("estado");
  let query = aplicarBusqueda(
    client
      .from("clientes_busqueda_erp")
      .select("nombre,documento,telefono,correo,placas,activo"),
    textoCliente(corto("q")),
  )
    .order("nombre")
    .order("id");
  if (etiqueta) query = query.contains("etiquetas", [etiqueta]);
  if (estado === "activos" || estado === "inactivos")
    query = query.eq("activo", estado === "activos");
  const { data, error } = await query.limit(limiteExportacion + 1);
  if (error) return errorExportacion();
  const filas = (data ?? []).map((c) => [
    c.nombre,
    c.documento ?? "",
    c.telefono ?? "",
    c.correo ?? "",
    c.placas ?? "",
    c.activo ? "Activo" : "Inactivo",
  ]);
  return respuestaXlsx(
    "clientes",
    [
      {
        nombre: "Clientes",
        filas: [
          ["Cliente", "Documento", "Teléfono", "Correo", "Placas", "Estado"],
          ...filas,
        ],
        anchos: [44, 16, 16, 30, 24, 10],
      },
    ],
    filas.length > limiteExportacion,
  );
}
