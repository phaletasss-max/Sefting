import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { contextoCotizacion } from "@/lib/sistema/contexto-cotizacion";
import { getCompany } from "@/lib/db/public";
import { prepararLogo } from "@/lib/sistema/documentos-venta/logo";
import { renderCotizacion } from "@/lib/sistema/cotizacion-pdf";
import {
  estimarCotizacion,
  estimarLinea,
} from "@/lib/sistema/cotizaciones-borrador";
const schema = z.object({
  visita: z.uuid().optional(),
  cliente: z.string().trim().min(1).max(120),
  placa: z.string().max(12),
  origen: z.enum(["taller", "mostrador"]),
  vigencia: z.coerce.number().int().min(1).max(365),
  condiciones: z.string().max(1000),
  garantia: z.string().max(500),
  tasa: z.string().max(6),
  lineas: z
    .array(
      z.object({
        descripcion: z.string().trim().min(1).max(240),
        cantidad: z.string().max(14),
        unidad: z.string().trim().min(1).max(12),
        precio: z.string().max(13),
        descuento: z.string().max(13),
        afectacion: z.enum(["gravado", "exonerado"]),
      }),
    )
    .min(1)
    .max(100),
});
export async function POST(request: Request) {
  const { client, profile } = await requireAccess();
  if (!["admin", "vendedor"].includes(profile.rol))
    return new Response(null, { status: 403 });
  if (request.headers.get("origin") !== new URL(request.url).origin)
    return new Response("Origen inválido", { status: 403 });
  const texto = await request.text();
  if (texto.length > 100000)
    return new Response("Borrador demasiado grande", { status: 413 });
  let raw: unknown;
  try {
    raw = JSON.parse(texto);
  } catch {
    return new Response("JSON inválido", { status: 400 });
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success)
    return new Response("Revisa los datos del borrador", { status: 400 });
  const d = parsed.data,
    t = estimarCotizacion(d.lineas, d.tasa);
  if (!t || (d.origen === "taller" && !d.placa.trim()))
    return new Response("Completa las líneas y la placa", { status: 400 });
  let contexto = null;
  if (d.visita) {
    if (d.origen !== "taller")
      return new Response("Origen incompatible", { status: 400 });
    const q = await client.rpc("acta_visita_erp", { p_visita: d.visita });
    if (q.error)
      return new Response("No se pudo verificar la visita", { status: 409 });
    contexto = contextoCotizacion(q.data, d.visita);
    if (!contexto)
      return new Response("Visita no disponible para cotizar", { status: 409 });
  }
  const empresa = await getCompany(),
    logo = await prepararLogo({}, false);
  if (!logo || !empresa.name || !/^\d{11}$/.test(empresa.ruc))
    return new Response("Configura los datos y logo de la empresa", {
      status: 409,
    });
  const pdf = await renderCotizacion(
    {
      empresa: {
        nombre: empresa.name,
        ruc: empresa.ruc,
        direccion: empresa.address,
        telefono: empresa.phone,
      },
      referencia: contexto
        ? "BORRADOR · Visita " + contexto.visita
        : "BORRADOR LOCAL",
      fecha: new Intl.DateTimeFormat("es-PE", {
        timeZone: "America/Lima",
        dateStyle: "short",
      }).format(new Date()),
      cliente: contexto?.cliente ?? d.cliente,
      documento: contexto?.documento,
      telefono: contexto?.telefono,
      vehiculo:
        contexto?.vehiculo ?? (d.origen === "taller" ? d.placa : undefined),
      vigencia: d.vigencia + " días (simulación)",
      condiciones: d.condiciones,
      garantia: d.garantia,
      prueba: true,
      lineas: d.lineas.map((l) => ({
        descripcion: l.descripcion,
        cantidad: l.cantidad,
        unidad: l.unidad,
        precio: Number(l.precio),
        descuento: Number(l.descuento),
        total: estimarLinea(l, d.tasa)!.total / 100,
        afectacion: l.afectacion,
      })),
      subtotal: t.subtotal / 100,
      igv: t.igv / 100,
      total: t.total / 100,
      descuento: t.descuento / 100,
    },
    logo,
  );
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="cotizacion-prueba.pdf"',
      "Cache-Control": "private, no-store",
    },
  });
}
