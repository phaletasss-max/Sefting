import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { documentPdf } from "@/lib/sistema/pdf";
import { dateTime, sol } from "@/lib/sistema/taller";
import { numeroVenta, rolesVentas } from "@/lib/sistema/ventas";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { client, profile } = await requireAccess();
  const id = z.uuid().safeParse((await params).id);
  const headers = new Headers({ "Cache-Control": "private, no-store" });
  if (!rolesVentas.includes(profile.rol) || !id.success)
    return new Response(null, { status: 404, headers });

  const [cabecera, lineas] = await Promise.all([
    client
      .from("ventas_taller")
      .select(
        "numero,cliente,documento,placa,subtotal,igv,total,registrada,anulada,motivo_anulacion",
      )
      .eq("id", id.data)
      .maybeSingle(),
    client
      .from("ventas_taller_items")
      .select(
        "tipo,descripcion,cantidad,precio_unitario,subtotal,precio_con_igv",
      )
      .eq("venta_id", id.data)
      .order("orden"),
  ]);
  if (cabecera.error || lineas.error)
    return new Response("No se pudo consultar la nota de venta.", {
      status: 503,
      headers,
    });
  if (!cabecera.data) return new Response(null, { status: 404, headers });
  const venta = cabecera.data;
  const numero = numeroVenta(venta.numero);
  const pdf = await documentPdf(`Nota de venta ${numero}`, [
    "Documento interno sin validez tributaria",
    ...(venta.anulada ? [`ANULADA · ${venta.motivo_anulacion}`] : []),
    `Registro: ${dateTime.format(new Date(venta.registrada))}`,
    `Cliente: ${venta.cliente}${venta.documento ? ` · ${venta.documento}` : ""}`,
    venta.placa ? `Placa: ${venta.placa}` : "Venta de mostrador",
    ...lineas.data.map(
      (linea) =>
        `${linea.tipo === "repuesto" ? "Repuesto" : "Servicio"}: ${linea.descripcion} · ${linea.cantidad} × ${sol.format(linea.precio_con_igv ?? linea.precio_unitario)}${linea.precio_con_igv != null ? " con IGV" : ` · ${sol.format(linea.subtotal)}`}`,
    ),
    `Subtotal: ${sol.format(venta.subtotal)}`,
    `IGV: ${sol.format(venta.igv)}`,
    `Total: ${sol.format(venta.total)}`,
  ]);
  headers.set("Content-Type", "application/pdf");
  headers.set(
    "Content-Disposition",
    `attachment; filename="sefting-${numero}.pdf"`,
  );
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(Buffer.from(pdf), { headers });
}
