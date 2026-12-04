import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { consultarCuenta } from "@/lib/sistema/estado-cuenta-consulta";
import { getCompany } from "@/lib/db/public";
import { prepararLogo } from "@/lib/sistema/documentos-venta/logo";
import { renderEstadoCuenta } from "@/lib/sistema/estado-cuenta-pdf";
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { client, profile } = await requireAccess();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success || !["admin", "vendedor", "caja"].includes(profile.rol))
    return new Response(null, { status: 404 });
  const r = await consultarCuenta(client, id.data);
  if (r.estado !== "ok")
    return new Response("Estado de cuenta no disponible", {
      status: r.estado === "no_existe" ? 404 : 409,
    });
  const empresa = await getCompany(),
    logo = await prepararLogo({}, false);
  if (!logo || !empresa.name || !/^\d{11}$/.test(empresa.ruc))
    return new Response("Configura razón social, RUC y logo", { status: 409 });
  const pdf = await renderEstadoCuenta(
    r.cuenta,
    r.cliente,
    { nombre: empresa.name, ruc: empresa.ruc },
    logo,
    new Date().toISOString(),
  );
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition":
        (new URL(req.url).searchParams.get("descargar") === "1"
          ? "attachment"
          : "inline") +
        '; filename="estado-cuenta-' +
        id.data.slice(0, 8) +
        '.pdf"',
      "Cache-Control": "private, no-store",
    },
  });
}
