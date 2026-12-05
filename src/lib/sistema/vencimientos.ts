import { z } from "zod";

/** Plazo de aviso del tablero para SOAT, revisión técnica y mantenimientos (PT-27.5). */
export const diasAlerta = 30;

const fecha = z
  .string()
  .trim()
  .transform((v) => v || null)
  .pipe(z.iso.date({ error: "Usa una fecha válida." }).nullable());

export const vencimientosVehiculo = z.object({
  id: z.uuid(),
  soat_vence: fecha,
  revision_tecnica_vence: fecha,
});

export type AlertaVehiculo = {
  tipo: "soat" | "revision_tecnica" | "mantenimiento";
  vehiculo_id: string;
  placa: string;
  cliente: string;
  detalle: string;
  vence: string | null;
  dias: number | null;
  mantenimiento_id: string | null;
};

/** «vence hoy», «vence en 5 días», «venció hace 2 días» o «llegó al kilometraje». */
export function textoVencimiento(dias: number | null) {
  if (dias === null) return "llegó al kilometraje";
  if (dias === 0) return "vence hoy";
  if (dias === 1) return "vence mañana";
  if (dias > 0) return `vence en ${dias} días`;
  return dias === -1 ? "venció ayer" : `venció hace ${-dias} días`;
}

export const fechaCorta = (d: string) => d.split("-").reverse().join("/");
