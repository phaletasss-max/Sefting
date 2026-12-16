import "server-only";
import type { requireAccess } from "./auth";
import { datosActaVisita } from "./actas";
import {
  detalleEntrega,
  referenciasEntrega,
  type DetalleEntrega,
} from "./detalle-entrega";
import { renderActa } from "./actas-pdf";
import { renderActaCompacta } from "./acta-compacta-pdf";
import { EvidenciaIncompleta, evidenciaParaPdf } from "./evidencias-acta";
import {
  aprobacionCotizacion,
  lineasConformidad,
  coincideDetalle,
  type ReferenciasActa,
} from "./acta-comercial";
import {
  datosDocumentoVenta,
  ventaParaDocumento,
} from "./documentos-venta/desde-venta";
import { prepararLogo } from "./documentos-venta/logo";
import { referenciaCotizacion } from "./cotizacion-documento";

type Client = Awaited<ReturnType<typeof requireAccess>>["client"];

export type PdfActa =
  | { ok: true; pdf: Uint8Array; placa: string }
  | { ok: false; status: number; mensaje: string | null };

const falla = (status: number, mensaje: string | null = null): PdfActa => ({
  ok: false,
  status,
  mensaje,
});

/**
 * PDF vigente del acta de ingreso o salida de una visita, con el cliente del usuario.
 * Lo usan la ruta /sistema/documento/[tipo]/[id] y el documento que se presenta antes de
 * firmar (PT-20), para que ambos sean exactamente el mismo documento.
 * «estricto» (documento para firmar): falla si falta cualquier evidencia o referencia, en vez
 * de imprimir el acta incompleta.
 */
export async function generarPdfActa(
  client: Client,
  id: string,
  tipo: "ingreso" | "salida",
  opciones: { detalle?: boolean; estricto?: boolean } = {},
): Promise<PdfActa> {
  const { data, error } = await client.rpc("acta_visita_erp", {
    p_visita: id,
  });
  const datos = datosActaVisita.safeParse(data);
  if (error || !datos.success || !datos.data.actas.some((a) => a.tipo === tipo))
    return falla(404);
  let copia: DetalleEntrega | null = null;
  if (tipo === "salida") {
    const q = await client.rpc("detalle_entrega_acta_erp", { p_visita: id });
    if (q.error)
      return falla(409, "No se pudo verificar el detalle original de entrega");
    if (q.data !== null) {
      const p = detalleEntrega.safeParse(q.data);
      if (!p.success || p.data.visita !== id)
        return falla(409, "Detalle de entrega no verificable");
      copia = p.data;
      datos.data.trabajos = copia.lineas;
      datos.data.aviso_trabajos = referenciasEntrega(copia).aviso;
    } else
      datos.data.aviso_trabajos =
        "Acta histórica: el detalle procede de registros vigentes, no de una copia conservada al entregar.";
  }
  // Número de la orden de trabajo y motivo de ingreso (PT-21.1).
  const ot = await client
    .from("ordenes_trabajo")
    .select("id,codigo,motivo_ingreso,problemas_reportados")
    .eq("visita_id", id)
    .maybeSingle();
  if (ot.error) return falla(409, "No se pudo consultar la orden de trabajo");
  // Piezas retiradas vigentes para el acta de salida (PT-23.2).
  if (ot.data && tipo === "salida") {
    const piezas = await client
      .from("ot_piezas_retiradas")
      .select("descripcion,cantidad,unidad,cliente_se_lleva")
      .eq("orden_id", ot.data.id)
      .is("anulada", null)
      .order("registrada");
    if (piezas.error)
      return falla(409, "No se pudo consultar las piezas retiradas");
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
  const detalle = !!opciones.detalle || !configurada;
  // PT-16: firmas en pantalla (y fotos) del bucket privado, con el cliente del usuario.
  let evidencia;
  try {
    evidencia = await evidenciaParaPdf(client, id, tipo, !!opciones.estricto);
  } catch (e) {
    if (e instanceof EvidenciaIncompleta) return falla(409, e.message);
    throw e;
  }
  const placa = datos.data.vehiculo.placa;
  if (detalle || !logo)
    return {
      ok: true,
      placa,
      pdf: await renderActa(datos.data, tipo, logo, false, evidencia),
    };
  const [acta, cotizacion, aprobada, venta] = await Promise.all([
    client
      .from("actas")
      .select("id")
      .eq("visita_id", id)
      .eq("tipo", tipo)
      .maybeSingle(),
    // Tabla anterior al módulo de cotizaciones: solo la tienen las visitas antiguas.
    client.from("cotizaciones").select("id").eq("visita_id", id).maybeSingle(),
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
    return falla(409, "No se pudo verificar las referencias del acta");
  // Hora de emisión del acta (migración 20261216120000). Se consulta aparte: si la base
  // todavía no tiene la columna, el acta se imprime como «no registrada» en vez de fallar.
  const emision = await client
    .from("actas")
    .select("revisada_en")
    .eq("id", acta.data.id)
    .maybeSingle();
  if (opciones.estricto && emision.error)
    return falla(409, "No se pudo consultar la emisión del acta");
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
      return falla(409, "No se pudo consultar la venta del acta");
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
        c.serie + "-" + c.numero + " (" + c.estado + ", " + c.ambiente + ")";
  } else if (tipo === "salida" && datos.data.trabajos.length)
    refs.aviso =
      "La venta cambió mientras se generaba el acta; vuelve a abrirla para ver el detalle.";
  if (tipo === "salida" && !copia)
    refs.aviso = [datos.data.aviso_trabajos, refs.aviso]
      .filter(Boolean)
      .join(" ");
  return {
    ok: true,
    placa,
    pdf: await renderActaCompacta(
      datos.data,
      tipo,
      logo,
      refs,
      false,
      evidencia,
    ),
  };
}
