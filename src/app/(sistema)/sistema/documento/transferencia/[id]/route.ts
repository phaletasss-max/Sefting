import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { getCompany } from "@/lib/db/public";
import { prepararLogo } from "@/lib/sistema/documentos-venta/logo";
import {
  cabeceraTransferencia,
  columnasCabecera,
  columnasLinea,
  guiaTransferencia,
  lineaTransferencia,
} from "@/lib/sistema/transferencias";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { client, profile } = await requireAccess();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success || profile.rol === "mecanico")
    return new Response(null, { status: 404 });
  const [t, l, a] = await Promise.all([
    client
      .from("transferencias_erp")
      .select(columnasCabecera)
      .eq("id", id.data)
      .maybeSingle(),
    client
      .from("transferencia_lineas_erp")
      .select(columnasLinea)
      .eq("transferencia_id", id.data)
      .order("orden"),
    client.from("almacenes").select("codigo,nombre"),
  ]);
  if (t.error || l.error || a.error)
    return new Response("No se pudo consultar la transferencia", {
      status: 500,
    });
  if (!t.data) return new Response(null, { status: 404 });
  const cabecera = cabeceraTransferencia.safeParse(t.data);
  const lineas = z.array(lineaTransferencia).min(1).safeParse(l.data);
  if (!cabecera.success || !lineas.success)
    return new Response("Transferencia incompleta. Actualiza e intenta.", {
      status: 409,
    });
  const empresa = await getCompany();
  const logo = await prepararLogo({}, false);
  const pdf = await guiaTransferencia(
    cabecera.data,
    lineas.data,
    Object.fromEntries((a.data ?? []).map((x) => [x.codigo, x.nombre])),
    { nombre: empresa.name || "Sefting", ruc: empresa.ruc },
    logo ?? undefined,
  );
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition":
        (new URL(req.url).searchParams.get("descargar") === "1"
          ? "attachment"
          : "inline") +
        `; filename="guia-transferencia-TR-${cabecera.data.numero}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
