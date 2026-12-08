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
  // Una devolución posterior no borra lo entregado: la ruta la anota como aviso.
  if (datos.venta.anulada || !datos.items.length) return null;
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
  /**
   * Cotización aprobada de la visita («COT-… / versión N», como en su PDF) o, en visitas
   * antiguas, el id de la cotización anterior al módulo de cotizaciones.
   */
  cotizacion?: string;
  orden?: string;
  venta?: string;
  comprobante?: string;
  lineas?: LineaConformidad[];
  /** Nota visible cuando la venta cambió después de la entrega. */
  aviso?: string;
};

/** La conformidad física no demuestra que se ejecutó el 100 % de una cotización. */
export function textoConstancia(
  datos: DatosActaVisita,
  referencias: ReferenciasActa,
  plantilla = false,
): string[] {
  if (plantilla)
    return [
      "Mediante el presente documento, se deja constancia de la entrega del vehículo, sus llaves y los servicios y repuestos consignados, por parte de " +
        (datos.empresa?.nombre ?? "SEFTING") +
        " (RUC N.° " +
        (datos.empresa?.ruc ?? "____________") +
        ").",
      "Se registra la conformidad u observaciones del receptor. En constancia, se suscribe el presente documento para los fines administrativos correspondientes. La firma no implica renuncia a reclamar.",
    ];
  const acta = datos.actas.find((a) => a.tipo === "salida");
  const empresa =
    (datos.empresa?.nombre ?? "SEFTING") +
    " (RUC N.° " +
    (datos.empresa?.ruc ?? "No registrado") +
    ")";
  const cliente = datos.cliente.nombre;
  const detalle = referencias.lineas?.length
    ? " y los servicios realizados y repuestos entregados según el detalle de venta consignado"
    : "";
  const conformidad =
    acta?.conforme === true
      ? "El receptor declara recibir conforme."
      : acta?.conforme === false
        ? "El receptor recibe con las observaciones registradas."
        : "La conformidad del receptor no consta en el registro.";
  return [
    "Mediante el presente documento, se deja constancia de que " +
      empresa +
      " ha devuelto a " +
      cliente +
      " el vehículo con las llaves registradas" +
      detalle +
      ", en la fecha y hora indicadas.",
    conformidad +
      " En constancia, se suscribe el presente documento para los fines administrativos correspondientes. La firma no implica renuncia a reclamar.",
  ];
}
