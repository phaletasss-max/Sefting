import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import {
  hojaExistencias,
  type FilaExistencia,
} from "@/lib/sistema/existencias-exportacion";
import {
  errorExportacion,
  limiteExportacion,
  respuestaXlsx,
} from "@/lib/sistema/exportar";

/** Existencias con la búsqueda del listado: físico, reservado y disponible, como la pantalla. */
export async function GET(req: Request) {
  const { client, profile } = await requireAccess();
  if (profile.rol === "mecanico") return new Response(null, { status: 404 });
  const q = z
    .string()
    .trim()
    .max(80)
    .catch("")
    .parse(new URL(req.url).searchParams.get("q") ?? "");
  const { data, error } = await client.rpc("exportar_existencias_erp", {
    p_termino: q,
  });
  if (error) return errorExportacion();
  const filas = (data ?? []) as FilaExistencia[];
  return respuestaXlsx(
    "existencias",
    [hojaExistencias(filas)],
    filas.length > limiteExportacion,
  );
}
