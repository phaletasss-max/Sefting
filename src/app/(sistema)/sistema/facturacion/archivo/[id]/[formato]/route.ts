import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import {
  avisoDocumento,
  codigoDocumento,
  columnasDocumento,
  documentoXml,
  tiposDocumento,
  type DocumentoServicio,
} from "@/lib/sistema/facturacion";
import { documentPdf } from "@/lib/sistema/pdf";
import { dateTime, sol } from "@/lib/sistema/taller";

export async function GET(
  _request: Request,
  context: RouteContext<"/sistema/facturacion/archivo/[id]/[formato]">,
) {
  const { client, profile } = await requireAccess();
  const { id, formato } = await context.params;
  if (
    !["admin", "caja"].includes(profile.rol) ||
    !z.uuid().safeParse(id).success ||
    !["xml", "pdf"].includes(formato)
  ) {
    return new Response(null, { status: 404 });
  }

  const { data, error } = await client
    .from("documentos_servicio")
    .select(columnasDocumento)
    .eq("id", id)
    .maybeSingle();
  const headers = new Headers({ "Cache-Control": "private, no-store" });
  if (error)
    return new Response("No se pudo obtener el documento.", {
      status: 503,
      headers,
    });
  if (!data) return new Response(null, { status: 404, headers });

  const doc = data as DocumentoServicio;
  headers.set(
    "Content-Disposition",
    `attachment; filename="sefting-${doc.id}.${formato}"`,
  );
  headers.set("X-Content-Type-Options", "nosniff");
  if (formato === "xml") {
    headers.set("Content-Type", "application/xml; charset=utf-8");
    return new Response(documentoXml(doc), { headers });
  }

  const pdf = await documentPdf(tiposDocumento[doc.tipo], [
    avisoDocumento(doc.estado),
    "Sefting · " + codigoDocumento(doc.id),
    "Registro: " + dateTime.format(new Date(doc.creado)),
    "Placa: " + doc.placa,
    "Receptor: " + doc.receptor,
    ...(doc.documento ? ["Documento: " + doc.documento] : []),
    "Servicio: " + doc.detalle,
    "Subtotal: " + sol.format(doc.subtotal),
    "Impuesto: " + sol.format(doc.impuesto),
    "Total: " + sol.format(doc.total),
  ]);
  headers.set("Content-Type", "application/pdf");
  return new Response(Buffer.from(pdf), { headers });
}
