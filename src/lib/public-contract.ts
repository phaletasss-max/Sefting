import { z } from "zod";

export const productContract = z.strictObject({
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  nombre: z.string().min(1),
  categoria: z.string(),
  marca: z.string(),
  descripcion: z.string(),
  unidad: z.string(),
  disponible: z.literal(true),
});
export const companyContract = z.strictObject({
  nombre: z.string().min(1),
  nombre_comercial: z.string().min(1),
  ruc: z.string().regex(/^\d{11}$/),
  direccion: z.string().min(1),
  ciudad: z.string().min(1),
  telefono: z.string().min(1),
  whatsapp: z.string().regex(/^519\d{8}$/),
  email: z.email(),
  rubro: z.string().min(1),
  eslogan: z.string().min(1),
});

export const productColumns = Object.keys(productContract.shape).join(",");
export const companyColumns = Object.keys(companyContract.shape).join(",");
export type PublicProduct = z.infer<typeof productContract>;
