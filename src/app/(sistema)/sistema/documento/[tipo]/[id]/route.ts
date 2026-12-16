import { z } from "zod";
import { getCompany } from "@/lib/db/public";
import { requireAccess } from "@/lib/sistema/auth";
import { documentPdf } from "@/lib/sistema/pdf";
import { dateTime } from "@/lib/sistema/taller";
import { datosActaVisita } from "@/lib/sistema/actas";
import { generarPdfActa } from "@/lib/sistema/acta-documento";
import { prepararLogo } from "@/lib/sistema/documentos-venta/logo";
import { renderCotizacion } from "@/lib/sistema/cotizacion-pdf";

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
    const r = await generarPdfActa(client, id, tipo, {
      detalle: new URL(request.url).searchParams.get("detalle") === "1",
    });
    if (!r.ok) return new Response(r.mensaje, { status: r.status });
    return new Response(Buffer.from(r.pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition":
          (new URL(request.url).searchParams.get("descargar") === "1"
            ? "attachment"
            : "inline") +
          '; filename="acta-' +
          tipo +
          "-" +
          r.placa +
          '.pdf"',
        "Cache-Control": "private, no-store",
      },
    });
  }
  if (tipo === "orden") {
    const { data, error } = await client
      .from("ordenes_trabajo")
      .select(
        "id,codigo,placa,descripcion,motivo_ingreso,problemas_reportados,creada,garantia_dias,garantia_hasta",
      )
      .eq("visita_id", id)
      .maybeSingle();
    if (error)
      return new Response("No se pudo consultar la orden", { status: 500 });
    if (!data) return new Response(null, { status: 404 });
    const lines = [
      "N.° de orden de trabajo: " + data.codigo,
      "Referencia de servicio: " + id,
      `Placa: ${data.placa}`,
      `Fecha de ingreso: ${dateTime.format(new Date(data.creada))}`,
      "Motivo de ingreso: " + (data.motivo_ingreso ?? "sin registrar"),
    ];
    if (data.problemas_reportados)
      lines.push("Reporta el cliente: " + data.problemas_reportados);
    lines.push(
      "Instrucciones: " +
        (data.descripcion || "pendientes de asignar al mecánico responsable"),
    );
    if (data.garantia_dias) lines.push(`Garantía: ${data.garantia_dias} días`);
    if (data.garantia_hasta)
      lines.push("Vigencia hasta: " + data.garantia_hasta);
    lines.push(
      "Detalle de la orden registrada. Las líneas autorizadas y ejecutadas aún no se guardan individualmente en este esquema.",
      "Responsable: __________________________",
    );
    const empresa = await getCompany(),
      logo = await prepararLogo({}, false);
    if (!logo || !empresa.name.trim() || !/^\d{11}$/.test(empresa.ruc))
      return new Response("Configura razón social, RUC y logo", {
        status: 409,
      });
    const pdf = await documentPdf("Orden de trabajo", lines, logo, {
      nombre: empresa.name,
      ruc: empresa.ruc,
    });
    return new Response(Buffer.from(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition":
          (new URL(request.url).searchParams.get("descargar") === "1"
            ? "attachment"
            : "inline") +
          '; filename="orden-' +
          data.codigo +
          '.pdf"',
        "Cache-Control": "private, no-store",
      },
    });
  } else if (tipo === "cotizacion") {
    const [q, contexto] = await Promise.all([
      client
        .from("cotizaciones")
        .select(
          "id,descripcion,creada,subtotal,igv,total,rechazada,motivo_rechazo",
        )
        .eq("visita_id", id)
        .maybeSingle(),
      client.rpc("acta_visita_erp", { p_visita: id }),
    ]);
    if (q.error || contexto.error)
      return new Response("No se pudo consultar la cotización.", {
        status: 500,
      });
    if (!q.data || !contexto.data) return new Response(null, { status: 404 });
    const datos = datosActaVisita.safeParse(contexto.data);
    if (!datos.success)
      return new Response("Datos de cotización incompletos.", { status: 500 });
    const empresa = datos.data.empresa;
    const logo = await prepararLogo({}, false);
    if (!empresa?.nombre.trim() || !/^\d{11}$/.test(empresa.ruc) || !logo)
      return new Response(
        "Configura la razón social, RUC y logo de la empresa antes de imprimir.",
        { status: 409 },
      );
    const c = q.data,
      v = datos.data.vehiculo;
    const pdf = await renderCotizacion(
      {
        empresa,
        referencia: c.id,
        fecha: dateTime.format(new Date(c.creada)),
        cliente: datos.data.cliente.nombre,
        documento: datos.data.cliente.documento,
        telefono: datos.data.cliente.telefono,
        vehiculo: [v.placa, v.marca, v.modelo, v.anio]
          .filter(Boolean)
          .join(" · "),
        estado: c.rechazada
          ? "RECHAZADA: " + (c.motivo_rechazo ?? "")
          : "Cotización registrada",
        lineas: [
          {
            descripcion: c.descripcion,
            cantidad: "1",
            unidad: "servicio",
            // La línea va sin IGV para que cuadre con el subtotal.
            precio: Number(c.subtotal),
            descuento: 0,
            total: Number(c.subtotal),
          },
        ],
        subtotal: Number(c.subtotal),
        igv: Number(c.igv),
        total: Number(c.total),
        condiciones:
          "Registro histórico: el importe corresponde al presupuesto global registrado; no contiene desglose de repuestos ni vigencia pactada.",
      },
      logo,
    );
    return new Response(Buffer.from(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition":
          (new URL(request.url).searchParams.get("descargar") === "1"
            ? "attachment"
            : "inline") +
          '; filename="cotizacion-' +
          c.id.slice(0, 8) +
          '.pdf"',
        "Cache-Control": "private, no-store",
      },
    });
  }
  return new Response(null, { status: 404 });
}
