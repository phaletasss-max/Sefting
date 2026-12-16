import { z } from "zod";
import { getCompany } from "@/lib/db/public";
import { requireAccess } from "@/lib/sistema/auth";
import { documentPdf } from "@/lib/sistema/pdf";
import { dateTime } from "@/lib/sistema/taller";
import { datosActaVisita } from "@/lib/sistema/actas";
import {detalleEntrega,referenciasEntrega,type DetalleEntrega} from "@/lib/sistema/detalle-entrega";
import { renderActa } from "@/lib/sistema/actas-pdf";
import { renderActaCompacta } from "@/lib/sistema/acta-compacta-pdf";
import { evidenciaParaPdf } from "@/lib/sistema/evidencias-acta";
import {
  aprobacionCotizacion,
  lineasConformidad,
  coincideDetalle,
  type ReferenciasActa,
} from "@/lib/sistema/acta-comercial";
import {
  datosDocumentoVenta,
  ventaParaDocumento,
} from "@/lib/sistema/documentos-venta/desde-venta";
import { prepararLogo } from "@/lib/sistema/documentos-venta/logo";
import { renderCotizacion } from "@/lib/sistema/cotizacion-pdf";
import { referenciaCotizacion } from "@/lib/sistema/cotizacion-documento";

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
    let copia: DetalleEntrega | null = null;
    if (tipo === "salida") {
      const q = await client.rpc("detalle_entrega_acta_erp",{p_visita:id});
      if(q.error) return new Response("No se pudo verificar el detalle original de entrega",{status:409});
      if(q.data!==null){
        const p=detalleEntrega.safeParse(q.data);
        if(!p.success||p.data.visita!==id)return new Response("Detalle de entrega no verificable",{status:409});
        copia=p.data;
        datos.data.trabajos=copia.lineas;
        datos.data.aviso_trabajos=referenciasEntrega(copia).aviso;
      }else datos.data.aviso_trabajos="Acta histórica: el detalle procede de registros vigentes, no de una copia conservada al entregar.";
    }
    // Número de la orden de trabajo y motivo de ingreso (PT-21.1).
    const ot = await client
      .from("ordenes_trabajo")
      .select("id,codigo,motivo_ingreso,problemas_reportados")
      .eq("visita_id", id)
      .maybeSingle();
    if (ot.error)
      return new Response("No se pudo consultar la orden de trabajo", {
        status: 409,
      });
    // Piezas retiradas vigentes para el acta de salida (PT-23.2).
    if (ot.data && tipo === "salida") {
      const piezas = await client
        .from("ot_piezas_retiradas")
        .select("descripcion,cantidad,unidad,cliente_se_lleva")
        .eq("orden_id", ot.data.id)
        .is("anulada", null)
        .order("registrada");
      if (piezas.error)
        return new Response("No se pudo consultar las piezas retiradas", {
          status: 409,
        });
      datos.data.piezas_retiradas = piezas.data.map((p) => ({
        ...p,
        cantidad: Number(p.cantidad),
      }));
    }
    if (ot.data && datos.data.orden)
      Object.assign(datos.data.orden, {
        codigo: ot.data.codigo,
        motivo_ingreso: ot.data.motivo_ingreso,
        problemas_reportados: ot.data.problemas_reportados,
      });
    const logo = await prepararLogo({}, false);
    // Un acta firmada siempre se puede imprimir: sin logo, razón social o RUC
    // válidos se usa el formato detallado, que no los exige.
    const configurada =
      !!logo &&
      !!datos.data.empresa?.nombre &&
      /^\d{11}$/.test(datos.data.empresa.ruc);
    const detalle =
      new URL(request.url).searchParams.get("detalle") === "1" || !configurada;
    // PT-16: firmas en pantalla (y fotos) del bucket privado, con el cliente del usuario.
    const evidencia = await evidenciaParaPdf(client, id, tipo);
    let pdf: Uint8Array;
    if (detalle || !logo)
      pdf = await renderActa(datos.data, tipo, logo, false, evidencia);
    else {
      const [acta, cotizacion, aprobada, venta] = await Promise.all([
        client
          .from("actas")
          .select("id")
          .eq("visita_id", id)
          .eq("tipo", tipo)
          .maybeSingle(),
        // Tabla anterior al módulo de cotizaciones: solo la tienen las visitas antiguas.
        client
          .from("cotizaciones")
          .select("id")
          .eq("visita_id", id)
          .maybeSingle(),
        client
          .from("visitas")
          .select("cotizacion_aprobada_id")
          .eq("id", id)
          .maybeSingle(),
        tipo === "salida"
          ? client
              .from("ventas_taller")
              .select("id")
              .eq("visita_id", id)
              .is("anulada", null)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ]);
      const cotizacionErp = aprobada.data?.cotizacion_aprobada_id
        ? await client
            .from("cotizaciones_erp")
            .select("codigo,version,aprobada_en,aprobada_nombre,aprobada_medio")
            .eq("id", aprobada.data.cotizacion_aprobada_id)
            .maybeSingle()
        : { data: null, error: null };
      if (
        acta.error ||
        cotizacion.error ||
        aprobada.error ||
        cotizacionErp.error ||
        venta.error ||
        !acta.data
      )
        return new Response("No se pudo verificar las referencias del acta", {
          status: 409,
        });
      // Hora de emisión del acta (migración 20261216120000). Se consulta aparte: si la base
      // todavía no tiene la columna, el acta se imprime como «no registrada» en vez de fallar.
      const emision = await client
        .from("actas")
        .select("revisada_en")
        .eq("id", acta.data.id)
        .maybeSingle();
      const refs: ReferenciasActa = {
        acta: acta.data.id,
        orden: ot.data?.codigo,
        // La cotización aprobada, con la referencia que imprime su PDF.
        cotizacion: cotizacionErp.data
          ? referenciaCotizacion(cotizacionErp.data)
          : cotizacion.data?.id,
        // Recepción preliminar: emisión real del acta y aprobación real de la cotización.
        revisadaEn: emision.error
          ? null
          : ((emision.data as { revisada_en?: string | null } | null)
              ?.revisada_en ?? null),
        aprobacion: aprobacionCotizacion.safeParse(cotizacionErp.data).data ?? null,
      };
      if (copia) {
        Object.assign(refs, referenciasEntrega(copia));
      } else if (venta.data) {
        const q = await client.rpc("documento_venta_erp", {
            p_venta: venta.data.id,
          }),
          v = datosDocumentoVenta.safeParse(q.data);
        if (q.error || !v.success || v.data.venta.id !== venta.data.id)
          return new Response("No se pudo consultar la venta del acta", {
            status: 409,
          });
        refs.venta = ventaParaDocumento(v.data, "nota").numeracion ?? undefined;
        const lineas = coincideDetalle(datos.data, v.data)
          ? lineasConformidad(v.data)
          : null;
        if (lineas) refs.lineas = lineas;
        else
          refs.aviso =
            "El detalle de la venta cambió después de registrar el acta; consulta la venta para ver los trabajos vigentes.";
        if (lineas && v.data.devuelto > 0)
          refs.aviso =
            "Después de la entrega se registró una devolución por S/ " +
            v.data.devuelto.toFixed(2) +
            "; el detalle muestra lo entregado.";
        const c = v.data.cpe;
        if (c)
          refs.comprobante =
            c.serie +
            "-" +
            c.numero +
            " (" +
            c.estado +
            ", " +
            c.ambiente +
            ")";
      } else if (tipo === "salida" && datos.data.trabajos.length)
        refs.aviso =
          "La venta cambió mientras se generaba el acta; vuelve a abrirla para ver el detalle.";
      if(tipo==="salida"&&!copia)refs.aviso=[datos.data.aviso_trabajos,refs.aviso].filter(Boolean).join(" ");
      pdf = await renderActaCompacta(
        datos.data,
        tipo,
        logo,
        refs,
        false,
        evidencia,
      );
    }
    return new Response(Buffer.from(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition":
          (new URL(request.url).searchParams.get("descargar") === "1"
            ? "attachment"
            : "inline") +
          '; filename="acta-' +
          tipo +
          "-" +
          datos.data.vehiculo.placa +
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
