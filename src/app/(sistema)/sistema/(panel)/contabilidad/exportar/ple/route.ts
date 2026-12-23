import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import {
  archivoPle,
  libroDiario,
  librosPle,
  type LibroPle,
} from "@/lib/sistema/contabilidad";
import { empresaErp } from "@/lib/sistema/empresa";
import { periodo } from "@/lib/sistema/regimen";

/** Borrador en texto de un libro electrónico. Solo de meses cerrados. */
export async function GET(request: Request) {
  const { client } = await requireAccess(true);
  const q = z
    .object({
      periodo,
      libro: z.enum(Object.keys(librosPle) as [LibroPle, ...LibroPle[]]),
    })
    .safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!q.success)
    return new Response("Periodo o libro inválido.", { status: 400 });
  const [{ data }, empresa] = await Promise.all([
    client.rpc("libro_diario_erp", {
      p_desde: q.data.periodo,
      p_hasta: q.data.periodo,
    }),
    empresaErp(client),
  ]);
  const diario = libroDiario.safeParse(data);
  if (!diario.success)
    return new Response("No se pudo preparar el libro.", { status: 503 });
  if (!diario.data.cerrado)
    return new Response("Cierra el mes antes de generar el archivo.", {
      status: 409,
    });
  if (!empresa)
    return new Response("Registra el RUC en Configuración → Empresa.", {
      status: 409,
    });
  const archivo = archivoPle(q.data.libro, empresa.ruc, diario.data);
  return new Response(archivo.contenido, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": `attachment; filename="${archivo.nombre}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
