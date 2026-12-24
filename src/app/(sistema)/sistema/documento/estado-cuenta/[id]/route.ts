import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { filtrosCuenta } from "@/lib/sistema/estado-cuenta-consulta";
import { generarPdfEstadoCuenta } from "@/lib/sistema/estado-cuenta-documento";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { client, profile } = await requireAccess();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success || !["admin", "vendedor", "caja"].includes(profile.rol))
    return new Response(null, { status: 404 });
  const url = new URL(req.url);
  const r = await generarPdfEstadoCuenta(
    client,
    id.data,
    filtrosCuenta(Object.fromEntries(url.searchParams)),
  );
  if (!r.ok) return new Response(r.mensaje, { status: r.status });
  return new Response(Buffer.from(r.pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition":
        (url.searchParams.get("descargar") === "1" ? "attachment" : "inline") +
        '; filename="estado-cuenta-' +
        id.data.slice(0, 8) +
        '.pdf"',
      "Cache-Control": "private, no-store",
    },
  });
}
