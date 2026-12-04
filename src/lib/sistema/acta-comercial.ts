import { type DatosActaVisita } from "./actas.ts";
import {
  ventaParaDocumento,
  type DatosDocumentoVenta,
} from "./documentos-venta/desde-venta.ts";

export type LineaConformidad = {
  cantidad: number;
  unidad: string;
  descripcion: string;
};
export function lineasConformidad(
  datos: DatosDocumentoVenta,
): LineaConformidad[] | null {
  if (datos.venta.anulada || datos.devuelto > 0 || !datos.items.length)
    return null;
  // Exactamente la misma transformación que usa la nota, boleta y factura.
  return ventaParaDocumento(datos, "nota").lineas.map((l) => ({
    cantidad: l.cantidad,
    unidad:
      l.unidad === "ZZ"
        ? "SERV"
        : l.unidad === "NIU"
          ? "UND"
          : (l.unidad ?? "No registrada"),
    descripcion: l.descripcion,
  }));
}
export function coincideDetalle(
  datos: DatosActaVisita,
  venta: DatosDocumentoVenta,
) {
  return (
    datos.vehiculo.placa === venta.venta.placa &&
    datos.trabajos.length === venta.items.length &&
    datos.trabajos.every(
      (l, i) =>
        l.tipo === venta.items[i].tipo &&
        l.descripcion === venta.items[i].descripcion &&
        l.cantidad === venta.items[i].cantidad,
    )
  );
}
export type ReferenciasActa = {
  acta?: string;
  cotizacion?: string;
  orden?: string;
  venta?: string;
  comprobante?: string;
  lineas?: LineaConformidad[];
};
