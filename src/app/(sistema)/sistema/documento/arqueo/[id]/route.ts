import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { getCompany } from "@/lib/db/public";
import { prepararLogo } from "@/lib/sistema/documentos-venta/logo";
import { renderArqueo } from "@/lib/sistema/arqueo-pdf";
const registro = z.object({
  id: z.uuid(),
  operador: z.string(),
  abierta: z.string(),
  cerrada: z.string(),
  apertura: z.number(),
  cobros_efectivo: z.number(),
  cobros_otros_medios: z.number(),
  ingresos_efectivo: z.number(),
  retiros_efectivo: z.number(),
  efectivo_esperado: z.number(),
  efectivo_contado: z.number(),
  diferencia: z.number(),
  cobros_tarjeta: z.number(),
  cobros_transferencia: z.number(),
  cobros_yape: z.number(),
  cobros_plin: z.number(),
  cobros_billetera: z.number(),
});
const detalle = z.object({
  explicacion: z.string().nullable(),
  caja_cierre_denominaciones: z.array(
    z.object({
      denominacion: z.number(),
      cantidad: z.number(),
      importe: z.number(),
    }),
  ),
});
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { client, profile } = await requireAccess();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success || !["admin", "caja"].includes(profile.rol))
    return new Response(null, { status: 404 });
  const q = await client
    .from("resumen_turnos_caja")
    .select(
      "id,operador,abierta,cerrada,apertura,cobros_efectivo,cobros_otros_medios,ingresos_efectivo,retiros_efectivo,efectivo_esperado,efectivo_contado,diferencia,cobros_tarjeta,cobros_transferencia,cobros_yape,cobros_plin,cobros_billetera",
    )
    .eq("id", id.data)
    .not("cerrada", "is", null)
    .maybeSingle();
  if (q.error)
    return new Response("No se pudo consultar el cierre", { status: 500 });
  if (!q.data) return new Response(null, { status: 404 });
  const datos = registro.safeParse(q.data);
  if (!datos.success)
    return new Response("Registro de cierre incompleto", { status: 409 });
  const cierre = await client
    .from("caja_cierres")
    .select(
      "explicacion,caja_cierre_denominaciones(denominacion,cantidad,importe)",
    )
    .eq("turno_id", id.data)
    .is("reabierto", null)
    .maybeSingle();
  if (cierre.error)
    return new Response("No se pudo consultar el arqueo", { status: 500 });
  const arqueo = cierre.data ? detalle.safeParse(cierre.data) : null;
  if (arqueo && !arqueo.success)
    return new Response("Registro de arqueo incompleto", { status: 409 });
  const empresa = await getCompany(),
    logo = await prepararLogo({}, false);
  if (!logo || !empresa.name || !/^\d{11}$/.test(empresa.ruc))
    return new Response("Configura razón social, RUC y logo", { status: 409 });
  const pdf = await renderArqueo(
    {
      ...datos.data,
      medios: [
        { medio: "Tarjeta", importe: datos.data.cobros_tarjeta },
        { medio: "Transferencia", importe: datos.data.cobros_transferencia },
        { medio: "Yape", importe: datos.data.cobros_yape },
        { medio: "Plin", importe: datos.data.cobros_plin },
        {
          medio: "Billetera digital (anterior)",
          importe: datos.data.cobros_billetera,
        },
      ].filter(
        (m) => m.importe !== 0 || m.medio !== "Billetera digital (anterior)",
      ),
      explicacion: arqueo?.data.explicacion ?? null,
      denominaciones: (arqueo?.data.caja_cierre_denominaciones ?? []).sort(
        (a, b) => b.denominacion - a.denominacion,
      ),
    },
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
        '; filename="arqueo-caja-' +
        id.data.slice(0, 8) +
        '.pdf"',
      "Cache-Control": "private, no-store",
    },
  });
}
