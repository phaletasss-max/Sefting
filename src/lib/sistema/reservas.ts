import { z } from "zod";

/** Estados de una reserva de stock (PT-04.1). */
export const estadosReserva = {
  activa: "Reservada",
  consumida: "Consumida",
  liberada: "Liberada",
} as const;

const reserva = z.object({
  id: z.string(),
  almacen: z.string(),
  almacen_nombre: z.string(),
  cantidad: z.coerce.number(),
  consumida: z.coerce.number(),
  estado: z.enum(["activa", "consumida", "liberada"]),
  creada: z.string(),
  cerrada: z.string().nullable(),
  motivo: z.string().nullable(),
});

const lineaReservada = z.object({
  linea_id: z.string(),
  orden: z.number(),
  producto_id: z.string(),
  descripcion: z.string(),
  unidad: z.string(),
  solicitada: z.coerce.number(),
  reservada: z.coerce.number(),
  consumida: z.coerce.number(),
  faltante: z.coerce.number(),
  reservas: z.array(reserva),
});
export type LineaReservada = z.infer<typeof lineaReservada>;

/** Valida la respuesta de reservas_cotizacion_erp; null si no tiene la forma esperada. */
export function leerReservasCotizacion(
  datos: unknown,
): LineaReservada[] | null {
  const r = z.array(lineaReservada).safeParse(datos);
  return r.success ? r.data : null;
}

const filaDisponible = z.object({
  producto_id: z.string(),
  almacen: z.string(),
  almacen_nombre: z.string(),
  fisico: z.coerce.number(),
  reservado: z.coerce.number(),
  disponible: z.coerce.number(),
});
export type FilaDisponible = z.infer<typeof filaDisponible>;

/** Valida la respuesta de stock_disponible_erp (PT-04.3); null si no tiene la forma esperada. */
export function leerStockDisponible(datos: unknown): FilaDisponible[] | null {
  const r = z.array(filaDisponible).safeParse(datos);
  return r.success ? r.data : null;
}

export const cantidadStock = new Intl.NumberFormat("es-PE", {
  maximumFractionDigits: 4,
});
