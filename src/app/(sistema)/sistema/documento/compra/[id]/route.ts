import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { getCompany } from "@/lib/db/public";
import { prepararLogo } from "@/lib/sistema/documentos-venta/logo";
import {
  cabeceraCompra,
  lineaCompra,
  validarDocumentoCompra,
} from "@/lib/sistema/compra-control";
import { renderCompra } from "@/lib/sistema/compra-pdf";
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { client, profile } = await requireAccess();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success || profile.rol !== "admin")
    return new Response(null, { status: 404 });
  const [c, l] = await Promise.all([
    client
      .from("compras_erp")
      .select(
        "id,numero,proveedor_nombre,total,creada_en,recibida_en,anulada,motivo_anulacion,referencia_proveedor,vence",
      )
      .eq("id", id.data)
      .maybeSingle(),
    client
      .from("lineas_compra_erp")
      .select("id,producto_nombre,almacen,cantidad,costo_unitario,subtotal", {
        count: "exact",
      })
      .eq("compra_id", id.data)
      .order("orden"),
  ]);
  if (c.error || l.error)
    return new Response("No se pudo consultar la orden", { status: 500 });
  if (!c.data) return new Response(null, { status: 404 });
  const cab = cabeceraCompra.safeParse(c.data),
    lineas = z.array(lineaCompra).safeParse(l.data);
  if (
    !cab.success ||
    !lineas.success ||
    l.count !== lineas.data.length ||
    !validarDocumentoCompra(cab.data, lineas.data)
  )
    return new Response(
      "Orden incompleta o importes inconsistentes. Actualiza e intenta nuevamente.",
      { status: 409 },
    );
  const empresa = await getCompany(),
    logo = await prepararLogo({}, false);
  if (!logo || !empresa.name || !/^\d{11}$/.test(empresa.ruc))
    return new Response("Configura razón social, RUC y logo", { status: 409 });
  const pdf = await renderCompra(
    cab.data,
    lineas.data,
    { nombre: empresa.name, ruc: empresa.ruc },
    logo,
  );
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition":
        (new URL(req.url).searchParams.get("descargar") === "1"
          ? "attachment"
          : "inline") +
        '; filename="orden-compra-OC-' +
        cab.data.numero +
        '.pdf"',
      "Cache-Control": "private, no-store",
    },
  });
}
