import type { requireAccess } from "@/lib/sistema/auth";
import {
  datosDocumentoVenta,
  documentosDisponibles,
  ventaParaDocumento,
} from "./desde-venta";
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
    numeracion: venta.numeracion,
    cliente: venta.cliente.nombre,
  };
}
