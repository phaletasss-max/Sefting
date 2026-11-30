import { z } from "zod";
import { services } from "@/content/site";

export function todayInPeru() {
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Lima",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return parts.format(new Date());
}

export const appointment = z.object({
  nombre: z.string().trim().min(2).max(100),
  telefono: z
    .string()
    .trim()
    .regex(/^\+?[\d ()-]{7,22}$/)
    .refine((value) => /^\d{7,15}$/.test(value.replace(/\D/g, ""))),
  placa: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{5,10}$/),
  servicio: z
    .string()
    .refine((value) => services.some((service) => service.slug === value)),
  fecha: z.iso.date().refine((value) => value >= todayInPeru()),
  mensaje: z.string().trim().max(600),
  sitio: z.literal("").optional(),
  token: z.string().max(2048).optional(),
});
