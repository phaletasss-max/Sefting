import { documentPdf } from "./pdf.ts";
import {
  validarDocumentoCompra,
  type CabeceraCompra,
  type LineaCompra,
} from "./compra-control.ts";
export async function renderCompra(
  c: CabeceraCompra,
  lineas: LineaCompra[],
  empresa: { nombre: string; ruc: string },
  logo: Uint8Array,
) {
  if (!validarDocumentoCompra(c, lineas))
    throw new Error("Importes de compra inconsistentes.");
  const sol = (n: number) => "S/ " + n.toFixed(2),
    fecha = (s: string) =>
      new Intl.DateTimeFormat("es-PE", {
        dateStyle: "short",
        timeStyle: "short",
        timeZone: "America/Lima",
      }).format(new Date(s));
  return documentPdf(
    "Orden de compra OC-" + c.numero,
    [
      "Proveedor: " + c.proveedor_nombre,
      "Fecha de registro: " + fecha(c.creada_en),
      "Estado registrado: " +
        (c.anulada
          ? "ANULADA"
          : c.recibida_en
            ? "RECIBIDA"
            : "PENDIENTE DE RECEPCIÓN"),
      ...(c.anulada
        ? ["Motivo de anulación: " + (c.motivo_anulacion ?? "No informado")]
        : []),
      ...(c.recibida_en ? ["Recepción: " + fecha(c.recibida_en)] : []),
      ...(c.referencia_proveedor
        ? ["Referencia proveedor: " + c.referencia_proveedor]
        : []),
      ...(c.vence ? ["Vencimiento: " + c.vence] : []),
      "DETALLE DE PRODUCTOS",
      ...lineas.flatMap((l, i) => [
        i + 1 + ". " + l.producto_nombre,
        "Almacén: " +
          l.almacen +
          " | " +
          l.cantidad +
          " x " +
          sol(l.costo_unitario) +
          " | Importe: " +
          sol(l.subtotal),
      ]),
      "TOTAL REGISTRADO: " + sol(c.total),
      "Documento interno de la orden registrada; no es comprobante fiscal ni acredita autorización de compra.",
      "Firma del responsable: __________________________",
    ],
    logo,
    empresa,
  );
}
