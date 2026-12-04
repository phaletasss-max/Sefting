import { z } from "zod";
import { datosActaVisita } from "./actas.ts";
export type ContextoCotizacion = {
  visita: string;
  cliente: string;
  documento: string | null;
  telefono: string | null;
  placa: string;
  vehiculo: string;
  solicitud: string;
};
export function contextoCotizacion(
  raw: unknown,
  id: string,
): ContextoCotizacion | null {
  const r = datosActaVisita.safeParse(raw);
  if (
    !z.uuid().safeParse(id).success ||
    !r.success ||
    r.data.visita.id !== id ||
    !["ingresado", "cotizado"].includes(r.data.visita.estado) ||
    r.data.visita.salida ||
    r.data.cotizacion?.rechazada
  )
    return null;
  const d = r.data;
  if (!d.cliente.nombre.trim() || !d.vehiculo.placa.trim()) return null;
  return {
    visita: id,
    cliente: d.cliente.nombre,
    documento: d.cliente.documento,
    telefono: d.cliente.telefono,
    placa: d.vehiculo.placa,
    vehiculo: [
      d.vehiculo.placa,
      d.vehiculo.marca,
      d.vehiculo.modelo,
      d.vehiculo.anio,
    ]
      .filter(Boolean)
      .join(" · "),
    solicitud: d.actas.find((a) => a.tipo === "ingreso")?.observaciones ?? "",
  };
}
