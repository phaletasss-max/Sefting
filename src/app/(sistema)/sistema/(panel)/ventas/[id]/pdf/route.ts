import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { generarPdfVenta } from "@/lib/sistema/documentos-venta/pdf-servidor";
import { rolesVentas } from "@/lib/sistema/ventas";

const consulta = z.object({
  doc: z.enum(["nota", "boleta", "factura"]).catch("nota"),
  formato: z.enum(["a4", "ticket"]).catch("a4"),
});

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { client, profile } = await requireAccess();
  const id = z.uuid().safeParse((await params).id);
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  if (!rolesVentas.includes(profile.rol) || !id.success)
    return new Response(null, { status: 404, headers });
  const { doc, formato } = consulta.parse(
    Object.fromEntries(new URL(request.url).searchParams),
  );
  const r = await generarPdfVenta(client, id.data, doc, formato);
  if (!r.ok) return new Response(r.mensaje, { status: r.status, headers });
  headers.set("Content-Type", "application/pdf");
  headers.set(
    "Content-Disposition",
    `inline; filename="sefting-${r.numeracion ?? `borrador-${doc}`}-${formato}.pdf"`,
  );
  return new Response(Buffer.from(r.pdf), { headers });
}
