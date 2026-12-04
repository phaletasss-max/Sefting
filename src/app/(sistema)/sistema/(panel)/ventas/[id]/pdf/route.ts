import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import {
  datosDocumentoVenta,
  documentosDisponibles,
  ventaParaDocumento,
} from "@/lib/sistema/documentos-venta/desde-venta";
import {
  renderBoleta,
  renderFactura,
  renderNota,
} from "@/lib/sistema/documentos-venta/pdf";
import { rolesVentas } from "@/lib/sistema/ventas";

const consulta = z.object({
  doc: z.enum(["nota", "boleta", "factura"]).catch("nota"),
  formato: z.enum(["a4", "ticket"]).catch("a4"),
});
const generadores = {
  nota: renderNota,
  boleta: renderBoleta,
  factura: renderFactura,
};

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

  const { data, error } = await client.rpc("documento_venta_erp", {
    p_venta: id.data,
  });
  if (error)
    return new Response("No se pudo consultar la venta.", {
      status: 503,
      headers,
    });
  if (!data) return new Response(null, { status: 404, headers });
  const datos = datosDocumentoVenta.safeParse(data);
  if (!datos.success)
    return new Response("La venta tiene datos incompletos.", {
      status: 422,
      headers,
    });
  if (!documentosDisponibles(datos.data).includes(doc))
    return new Response(null, { status: 404, headers });

  const venta = ventaParaDocumento(datos.data, doc, {
    establecimiento: process.env.CPE_ESTABLECIMIENTO,
  });
  const pdf = await generadores[doc](venta, formato, {
    nombreComercial: datos.data.emisor?.nombre_comercial,
    codigoSunatPredeterminado: process.env.CPE_CODIGO_PRODUCTO_PREDETERMINADO,
  });
  headers.set("Content-Type", "application/pdf");
  headers.set(
    "Content-Disposition",
    `inline; filename="sefting-${venta.numeracion}-${formato}.pdf"`,
  );
  return new Response(Buffer.from(pdf), { headers });
}
