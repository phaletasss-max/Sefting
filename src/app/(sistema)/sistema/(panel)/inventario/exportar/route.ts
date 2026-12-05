import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import {
  errorExportacion,
  limiteExportacion,
  numero,
  respuestaXlsx,
} from "@/lib/sistema/exportar";

/** Existencias con la búsqueda del listado. */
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
  const filas = (
    (data ?? []) as {
      codigo: string;
      nombre: string;
      categoria: string;
      marca: string;
      unidad: string;
      existencia: number;
    }[]
  ).map((p) => [
    p.codigo,
    p.nombre,
    p.categoria,
    p.marca,
    p.unidad,
    numero(p.existencia),
  ]);
  return respuestaXlsx(
    "existencias",
    [
      {
        nombre: "Existencias",
        filas: [
          ["Código", "Producto", "Categoría", "Marca", "Unidad", "Existencia"],
          ...filas,
        ],
        anchos: [20, 44, 22, 18, 10, 12],
      },
    ],
    filas.length > limiteExportacion,
  );
}
