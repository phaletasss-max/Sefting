import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { normalizarDocumentoCliente } from "@/lib/sistema/documentos-cliente";
import {
  errorExportacion,
  limiteExportacion,
  respuestaXlsx,
} from "@/lib/sistema/exportar";

/** Clientes con la búsqueda del listado. */
export async function GET(req: Request) {
  const { client, profile } = await requireAccess();
  if (profile.rol === "mecanico") return new Response(null, { status: 404 });
  const q = z
    .string()
    .trim()
    .max(80)
    .catch("")
    .parse(new URL(req.url).searchParams.get("q") ?? "");
  let query = client
    .from("clientes")
    .select("nombre,documento,telefono,activo")
    .order("nombre")
    .order("id");
  if (q) {
    const documento = normalizarDocumentoCliente(q);
    if (documento) query = query.eq("documento_normalizado", documento);
    else if (/^\d+$/.test(q)) query = query.eq("documento", q);
    else
      query = query.ilike("nombre", "%" + q.replace(/[\\%_]/g, "\\$&") + "%");
  }
  const { data, error } = await query.limit(limiteExportacion + 1);
  if (error) return errorExportacion();
  const filas = (data ?? []).map((c) => [
    c.nombre,
    c.documento ?? "",
    c.telefono ?? "",
    c.activo ? "Activo" : "Inactivo",
  ]);
  return respuestaXlsx(
    "clientes",
    [
      {
        nombre: "Clientes",
        filas: [["Cliente", "Documento", "Teléfono", "Estado"], ...filas],
        anchos: [44, 16, 16, 10],
      },
    ],
    filas.length > limiteExportacion,
  );
}
