import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { getCompany } from "@/lib/db/public";
import { documentPdf } from "@/lib/sistema/pdf";
import {
  lineasPdfPreparacion,
  muestraPreparacion,
  tituloPreparacion,
  xmlPreparacion,
  type DocumentoPreparacion,
} from "@/lib/sistema/cpe-documento";

export async function GET(
  _request: Request,
  context: RouteContext<"/sistema/facturacion/descarga/[id]/[formato]">,
) {
  const { client, profile } = await requireAccess();
  const { id, formato } = await context.params;
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  if (
    !["admin", "vendedor", "caja"].includes(profile.rol) ||
    (formato !== "pdf" && formato !== "xml") ||
    (id !== "muestra" && !z.uuid().safeParse(id).success)
  ) {
    return new Response(null, { status: 404, headers });
  }

  let doc: DocumentoPreparacion;
  if (id === "muestra") {
    const empresa = await getCompany();
    doc = muestraPreparacion({
      ruc: empresa.ruc,
      nombre: empresa.name,
      direccion: empresa.address,
      telefono: empresa.phone,
      email: empresa.email,
    });
  } else {
    const [record, items] = await Promise.all([
      client
        .from("preparaciones_cpe")
        .select(
          "id,tipo,estado,fecha,emisor_ruc,emisor_nombre,emisor_direccion,receptor_tipo,receptor_documento,receptor_nombre,forma_pago,saldo_pendiente,vencimiento,moneda,subtotal,igv,total",
        )
        .eq("id", id)
        .maybeSingle(),
      client
        .from("preparacion_cpe_items")
        .select(
          "nombre,unidad,cantidad,precio_unitario,descuento,subtotal,igv,total",
        )
        .eq("preparacion_id", id)
        .order("id"),
    ]);
    if (record.error || items.error)
      return new Response("No se pudo obtener la preparación.", {
        status: 503,
        headers,
      });
    if (!record.data) return new Response(null, { status: 404, headers });
    if (!items.data.length)
      return new Response("La preparación no tiene partidas.", {
        status: 409,
        headers,
      });
    doc = { ...record.data, lineas: items.data } as DocumentoPreparacion;
  }

  headers.set(
    "Content-Disposition",
    'attachment; filename="sefting-borrador-' + id + "." + formato + '"',
  );
  if (formato === "xml") {
    headers.set("Content-Type", "application/xml; charset=utf-8");
    return new Response(xmlPreparacion(doc), { headers });
  }
  headers.set("Content-Type", "application/pdf");
  return new Response(
    Buffer.from(
      await documentPdf(tituloPreparacion(doc), lineasPdfPreparacion(doc)),
    ),
    { headers },
  );
}
