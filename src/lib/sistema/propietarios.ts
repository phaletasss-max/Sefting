import { z } from "zod";

/** Vínculos de una persona o empresa con el vehículo (PT-27.4). */
export const etiquetaRelacion: Record<string, string> = {
  propietario: "Propietario",
  conductor: "Conductor",
  encargado: "Encargado",
};

const fecha = z
  .string()
  .trim()
  .transform((v) => v || null)
  .pipe(z.iso.date().nullable());

export const cambioPropietario = z.object({
  vehiculo: z.uuid(),
  cliente: z.uuid({ error: "Elige el nuevo propietario." }),
  desde: fecha,
  motivo: z
    .string()
    .trim()
    .min(3, { error: "Indica el motivo del cambio." })
    .max(300, { error: "El motivo admite hasta 300 caracteres." }),
});

export const vinculoVehiculo = z.object({
  vehiculo: z.uuid(),
  cliente: z.uuid({ error: "Elige al conductor o encargado." }),
  relacion: z.enum(["conductor", "encargado"], {
    error: "Elige si es conductor o encargado.",
  }),
  desde: fecha,
});

export const cierreVinculo = z.object({
  vehiculo: z.uuid(),
  id: z.uuid(),
  motivo: z
    .string()
    .trim()
    .min(3, { error: "Indica el motivo para cerrar el vínculo." })
    .max(300, { error: "El motivo admite hasta 300 caracteres." }),
});
