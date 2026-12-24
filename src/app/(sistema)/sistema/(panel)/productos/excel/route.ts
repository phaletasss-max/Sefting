import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { avisosCatalogo, leerCatalogo } from "@/lib/sistema/catalogo-completo";
import { hojaCatalogo } from "@/lib/sistema/catalogo-exportacion";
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
  const r = await leerCatalogo(client, tipo, q);
  if ("error" in r)
    return new Response(avisosCatalogo[r.error], {
      status: r.error === "consulta" ? 500 : 409,
    });
  const bytes = crearXlsx([
    hojaCatalogo(r.filas, tipo, profile.rol === "admin"),
  ]);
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
