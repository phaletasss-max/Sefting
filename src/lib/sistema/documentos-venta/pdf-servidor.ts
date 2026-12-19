import type { requireAccess } from "@/lib/sistema/auth";
import {
  datosDocumentoVenta,
  documentosDisponibles,
  ventaParaDocumento,
} from "./desde-venta";
import { emisionManual } from "../emision-manual";
import { fechaLocal } from "./modelo";
import { renderBoleta, renderFactura, renderNota } from "./pdf";

type Cliente = Awaited<ReturnType<typeof requireAccess>>["client"];
export type DocVenta = "nota" | "boleta" | "factura";
const generadores = {
  nota: renderNota,
  boleta: renderBoleta,
  factura: renderFactura,
};

/** PDF de la venta con los datos de la base (la misma salida que la descarga del panel). */
export async function generarPdfVenta(
  client: Cliente,
  id: string,
  doc: DocVenta,
  formato: "a4" | "ticket",
): Promise<
  | { ok: true; pdf: Uint8Array; numeracion: string | null; cliente: string }
  | { ok: false; status: number; mensaje: string | null }
> {
  const { data, error } = await client.rpc("documento_venta_erp", {
    p_venta: id,
  });
  if (error)
    return {
      ok: false,
      status: 503,
      mensaje: "No se pudo consultar la venta.",
    };
  if (!data) return { ok: false, status: 404, mensaje: null };
  const datos = datosDocumentoVenta.safeParse(data);
  if (!datos.success)
    return {
      ok: false,
      status: 422,
      mensaje: "La venta tiene datos incompletos.",
    };
  // PT-14.5: boleta o factura preparada que aún no se emitió en el portal de SUNAT.
  if (doc !== "nota" && !datos.data.cpe) {
    const { data: fila } = await client
      .from("emisiones_manuales_erp")
      .select("tipo,receptor,documento,direccion,creada")
      .eq("venta_id", id)
      .eq("estado", "pendiente")
      .maybeSingle();
    const preparada = emisionManual.safeParse(fila);
    if (preparada.success)
      datos.data.cpe = {
        ...preparada.data,
        serie: "",
        numero: 0,
        estado: "preparado",
        ambiente: "produccion",
        fecha_emision: fechaLocal(new Date(preparada.data.creada)).dia,
        pdf: null,
      };
  }
  if (!documentosDisponibles(datos.data).includes(doc))
    return { ok: false, status: 404, mensaje: null };
  const venta = ventaParaDocumento(datos.data, doc, {
    establecimiento: process.env.CPE_ESTABLECIMIENTO,
  });
  const pdf = await generadores[doc](venta, formato, {
    nombreComercial: datos.data.emisor?.nombre_comercial,
    codigoSunatPredeterminado: process.env.CPE_CODIGO_PRODUCTO_PREDETERMINADO,
  });
  return {
    ok: true,
    pdf,
    numeracion: venta.numeracion ?? null,
    cliente: venta.cliente.nombre,
  };
}
