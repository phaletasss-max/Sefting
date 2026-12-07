import { z } from "zod";

const comunes = {
  id: z.uuid(),
  activo: z.enum(["si", "no"]),
};

export const ubicacionFormulario = z.discriminatedUnion("tipo", [
  z.object({
    ...comunes,
    tipo: z.literal("sede"),
    nombre: z.string().trim().min(2).max(80),
  }),
  z.object({
    ...comunes,
    tipo: z.literal("bahia"),
    nombre: z.string().trim().min(2).max(40),
    orden: z.string().regex(/^\d{1,4}$/),
    exclusiva: z.enum(["si", "no"]),
  }),
]);

export const sedeFila = z.object({
  id: z.uuid(),
  nombre: z.string(),
  activo: z.boolean(),
});

export const bahiaFila = sedeFila.extend({
  orden: z.number().int(),
  exclusiva: z.boolean(),
});
