import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { generarPdfCompra } from "@/lib/sistema/compra-documento";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { client, profile } = await requireAccess();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success || profile.rol !== "admin")
    return new Response(null, { status: 404 });
  const r = await generarPdfCompra(client, id.data);
  if (!r.ok) return new Response(r.mensaje, { status: r.status });
  return new Response(Buffer.from(r.pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition":
        (new URL(req.url).searchParams.get("descargar") === "1"
          ? "attachment"
          : "inline") +
        '; filename="orden-compra-OC-' +
        r.numero +
        '.pdf"',
      "Cache-Control": "private, no-store",
    },
  });
}
