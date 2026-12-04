import { requireAccess } from "@/lib/sistema/auth";
import { renderActa } from "@/lib/sistema/actas-pdf";
import { renderActaCompacta } from "@/lib/sistema/acta-compacta-pdf";
import { prepararLogo } from "@/lib/sistema/documentos-venta/logo";
import { getCompany } from "@/lib/db/public";
import type { DatosActaVisita } from "@/lib/sistema/actas";
export async function GET(
  request: Request,
  { params }: { params: Promise<{ tipo: string }> },
) {
  const { profile } = await requireAccess();
  const { tipo } = await params;
  if (profile.rol === "mecanico" || (tipo !== "ingreso" && tipo !== "salida"))
    return new Response(null, { status: 404 });
  const empresa = await getCompany(),
    logo = await prepararLogo({}, false);
  if (!logo || !empresa.name || !/^\d{11}$/.test(empresa.ruc))
    return new Response("Configura razón social, RUC y logo", { status: 409 });
  const datos: DatosActaVisita = {
    visita: { id: "", ingreso: "", salida: null, estado: "" },
    empresa: {
      nombre: empresa.name,
      ruc: empresa.ruc,
      nombre_comercial: "",
      direccion: "",
      telefono: "",
    },
    cliente: { nombre: "", documento: null, telefono: null },
    vehiculo: {
      placa: "",
      marca: "",
      modelo: "",
      anio: null,
      color: null,
      vin: null,
    },
    actas: [],
    cotizacion: null,
    orden: null,
    trabajos: [],
  };
  const pdf =
    new URL(request.url).searchParams.get("detalle") === "1"
      ? await renderActa(datos, tipo, logo, true)
      : await renderActaCompacta(datos, tipo, logo, {}, true);
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": "inline; filename=plantilla-acta-" + tipo + ".pdf",
      "Cache-Control": "private, no-store",
    },
  });
}
