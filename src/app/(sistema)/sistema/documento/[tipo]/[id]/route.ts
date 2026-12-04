import { z } from "zod";
import { readFile } from "node:fs/promises";
import { requireAccess } from "@/lib/sistema/auth";
import { documentPdf } from "@/lib/sistema/pdf";
import { dateTime, sol } from "@/lib/sistema/taller";
import { datosActaVisita } from "@/lib/sistema/actas";
import { renderActa } from "@/lib/sistema/actas-pdf";
import { prepararLogo } from "@/lib/sistema/documentos-venta/logo";

const path = z.object({
  id: z.uuid(),
  tipo: z.enum(["ingreso", "salida", "cotizacion", "orden"]),
});
export async function GET(
  request: Request,
  { params }: { params: Promise<{ tipo: string; id: string }> },
) {
  const parsed = path.safeParse(await params);
  if (!parsed.success) return new Response(null, { status: 404 });
  const { client, profile } = await requireAccess();
  const { tipo, id } = parsed.data;
  if (profile.rol === "mecanico" && tipo !== "orden")
    return new Response(null, { status: 404 });
  if (tipo === "ingreso" || tipo === "salida") {
    const { data, error } = await client.rpc("acta_visita_erp", {
      p_visita: id,
    });
    const datos = datosActaVisita.safeParse(data);
    if (
      error ||
      !datos.success ||
      !datos.data.actas.some((a) => a.tipo === tipo)
    )
      return new Response(null, { status: 404 });
    const pdf = await renderActa(
      datos.data,
      tipo,
      await prepararLogo({}, false),
    );
    return new Response(Buffer.from(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": (new URL(request.url).searchParams.get("descargar")==="1"?"attachment":"inline")+"; filename=\"acta-"+tipo+"-"+datos.data.vehiculo.placa+".pdf\"",
        "Cache-Control": "private, no-store",
      },
    });
  }
  let lines: string[], title: string;
  if (tipo === "orden") {
    const { data } = await client
      .from("ordenes_trabajo")
      .select("placa,descripcion,creada,garantia_dias,garantia_hasta")
      .eq("visita_id", id)
      .maybeSingle();
    if (!data) return new Response(null, { status: 404 });
    title = "Orden de trabajo";
    lines = [
      `Placa: ${data.placa}`,
      `Fecha: ${dateTime.format(new Date(data.creada))}`,
      data.descripcion,
    ];
    if (data.garantia_dias) lines.push(`Garantía: ${data.garantia_dias} días`);
    if (data.garantia_hasta)
      lines.push(`Vigencia hasta: ${data.garantia_hasta}`);
  } else if (tipo === "cotizacion") {
    const { data } = await client
      .from("cotizaciones")
      .select("descripcion,creada,subtotal,igv,total")
      .eq("visita_id", id)
      .maybeSingle();
    if (!data) return new Response(null, { status: 404 });
    title = "Cotización";
    lines = [
      dateTime.format(new Date(data.creada)),
      data.descripcion,
      `Subtotal: ${sol.format(data.subtotal)}`,
      `IGV: ${sol.format(data.igv)}`,
      `Total: ${sol.format(data.total)}`,
    ];
  } else {
    const { data } = await client
      .from("actas")
      .select("registrada,kilometraje,combustible,observaciones")
      .eq("visita_id", id)
      .eq("tipo", tipo)
      .maybeSingle();
    if (!data) return new Response(null, { status: 404 });
    title = "Acta de " + tipo;
    lines = [
      dateTime.format(new Date(data.registrada)),
      `Kilometraje: ${data.kilometraje} km`,
    ];
    if (data.combustible) lines.push("Combustible: " + data.combustible);
    if (data.observaciones) lines.push(data.observaciones);
  }
  const logo = await readFile("public/media/favicon-sefting.png").catch(
    () => undefined,
  );
  const pdf = await documentPdf(
    title,
    [...lines, "Referencia interna: " + id],
    logo,
  );
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${tipo}-${id.slice(0, 8)}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
