import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import {
  hojaCatalogo,
  loteCatalogo,
  type FilaCatalogo,
} from "@/lib/sistema/catalogo-exportacion";
import { crearXlsx } from "@/lib/sistema/xlsx";
export async function GET(req: Request) {
  const { client, profile } = await requireAccess();
  if (!["admin", "vendedor", "caja", "almacen"].includes(profile.rol))
    return new Response(null, { status: 404 });
  const query = z
    .object({
      tipo: z.enum(["almacenable", "servicio"]),
      q: z.string().trim().max(80).default(""),
    })
    .safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!query.success) return new Response("Filtro inválido", { status: 400 });
  const { tipo, q } = query.data;
  const filas: FilaCatalogo[] = [],
    ids = new Set<string>();
  let total: number | null = null;
  const limite = 100,
    maximo = 2000;
  do {
    const r = await client.rpc("listar_productos_erp", {
      p_tipo: tipo,
      p_termino: q,
      p_limite: limite,
      p_desde: filas.length,
    });
    if (r.error)
      return new Response("No se pudo consultar el catálogo", { status: 500 });
    const lote = loteCatalogo(r.data, tipo, total, ids, limite);
    if (!lote)
      return new Response(
        "El catálogo cambió durante la consulta. Vuelve a intentar.",
        { status: 409 },
      );
    total = lote.total;
    if (total > maximo)
      return new Response(
        "Más de 2000 artículos. Aplica un filtro para exportar sin omitir registros.",
        { status: 409 },
      );
    if (!lote.filas.length && filas.length < total)
      return new Response("Consulta incompleta", { status: 409 });
    for (const f of lote.filas) {
      ids.add(f.id);
      filas.push(f);
    }
  } while (filas.length < total);
  const bytes = crearXlsx([hojaCatalogo(filas, tipo, profile.rol === "admin")]);
  return new Response(bytes, {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition":
        'attachment; filename="' +
        (tipo === "servicio" ? "servicios" : "productos") +
        '.xlsx"',
      "Cache-Control": "private, no-store",
    },
  });
}
