import { tipoActaPublica } from "@/lib/sistema/enlace-cliente";
import { leerActaCliente } from "@/lib/sistema/enlace-cliente-servidor";
import { renderActa } from "@/lib/sistema/actas-pdf";
import { prepararLogo } from "@/lib/sistema/documentos-venta/logo";

export const dynamic = "force-dynamic";

/**
 * PT-25.2 · Acta de ingreso o de salida (con la garantía) del enlace del portal. Formato detallado,
 * sin firmas ni fotos incrustadas, con el documento enmascarado y sin nombres del personal.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string; tipo: string }> },
) {
  const { token, tipo } = await params;
  const t = tipoActaPublica.safeParse(tipo);
  const datos = t.success ? await leerActaCliente(token, t.data) : null;
  const cabeceras = {
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow",
  };
  if (!t.success || !datos)
    return new Response("El documento no está disponible.", {
      status: 404,
      headers: cabeceras,
    });
  const pdf = await renderActa(
    datos,
    t.data,
    await prepararLogo({}, false),
    false,
  );
  return new Response(Buffer.from(pdf), {
    headers: {
      ...cabeceras,
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="acta-${t.data}-${datos.vehiculo.placa.replace(/[^A-Za-z0-9-]/g, "")}.pdf"`,
    },
  });
}
