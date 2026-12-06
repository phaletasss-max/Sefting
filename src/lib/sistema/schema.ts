import { z } from "zod";
export const roles = [
  "admin",
  "vendedor",
  "mecanico",
  "caja",
  "almacen",
] as const;
export const loginSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(256),
});
export const profileSchema = z.object({
  nombre: z.string().trim().min(2).max(120),
  rol: z.enum(roles),
  sede_id: z
    .union([z.uuid(), z.literal("")])
    .transform((value) => value || null),
  max_descuento: z.coerce.number().min(0).max(100),
  activo: z.boolean(),
});
export const passwordSchema = z.string().min(14).max(256);
export const codeSchema = z.string().regex(/^\d{6}$/);
