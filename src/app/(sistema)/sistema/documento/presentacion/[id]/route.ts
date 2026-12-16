import { createHash } from "node:crypto";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";

const documento = z.object({
  id: z.uuid(),
  tipo: z.enum(["ingreso", "salida"]),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  pdf: z.string(),
});

/**
 * PT-20: bytes exactos del acta presentada antes de firmar. Se sirven tal cual se guardaron y
 * solo si su SHA-256 coincide con el registrado.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) return new Response(null, { status: 404 });
  const { client, profile } = await requireAccess();
  if (profile.rol === "mecanico") return new Response(null, { status: 404 });
  const r = await client.rpc("presentacion_firma_acta_erp", {
    p_presentacion: id.data,
  });
  const d = documento.safeParse(r.data);
  if (r.error || !d.success) return new Response(null, { status: 404 });
  const pdf = Buffer.from(d.data.pdf, "base64");
  if (createHash("sha256").update(pdf).digest("hex") !== d.data.sha256)
    return new Response("La huella del documento no coincide", { status: 409 });
  return new Response(pdf, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition":
        (new URL(request.url).searchParams.get("descargar") === "1"
          ? "attachment"
          : "inline") +
        '; filename="acta-' +
        d.data.tipo +
        "-firmada-" +
        d.data.sha256.slice(0, 12) +
        '.pdf"',
      "Cache-Control": "private, no-store",
      "X-Sefting-SHA256": d.data.sha256,
    },
  });
}
