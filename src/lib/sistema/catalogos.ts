/**
 * Catálogos editables (PT-11.4), sin dependencias de Next para probarlos.
 *
 * - `puntosAdicionalesActa(client)`: puntos agregados a la revisión del acta (además de
 *   los 13 base de `actas.ts`). Las pantallas los pasan a `FormularioActa` en
 *   `adicionales`; la base exige los vigentes en `privado.revision_acta`.
 * - `puntosChecklist(client, plantilla)`: lista completa de una plantilla
 *   («revision_acta» o «control_calidad», esta última para PT-23).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { PuntoAdicional } from "./actas.ts";

export const plantillasChecklist = {
  revision_acta: "Revisión del vehículo en las actas",
  control_calidad: "Control de calidad antes de entregar",
} as const;
export type PlantillaChecklist = keyof typeof plantillasChecklist;

export const puntoChecklist = z.object({
  id: z.string(),
  plantilla: z.enum(["revision_acta", "control_calidad"]),
  clave: z.string(),
  etiqueta: z.string(),
  orden: z.number(),
  activo: z.boolean(),
  base: z.boolean(),
});
export type PuntoChecklist = z.infer<typeof puntoChecklist>;

const mensajeOrden = "El orden va de 0 a 9999.";
export const formularioPunto = z.object({
  id: z.union([z.literal(""), z.uuid()]),
  plantilla: z.enum(["revision_acta", "control_calidad"], {
    error: "Elige la lista.",
  }),
  etiqueta: z
    .string()
    .transform((s) => s.trim().replace(/\s+/g, " "))
    .pipe(
      z
        .string()
        .min(2, "Escribe el nombre del punto (2 a 80 caracteres).")
        .max(80, "Escribe el nombre del punto (2 a 80 caracteres)."),
    ),
  orden: z.coerce
    .number({ error: mensajeOrden })
    .int(mensajeOrden)
    .min(0, mensajeOrden)
    .max(9999, mensajeOrden),
  activo: z.enum(["si", "no"]).transform((v) => v === "si"),
});

export const formularioServicio = z.object({
  id: z.string().min(1).max(250),
  precio: z
    .string()
    .trim()
    .refine(
      (s) => s === "" || /^\d{1,8}(\.\d{1,2})?$/.test(s),
      "El precio lleva hasta dos decimales (ej. 120.50).",
    ),
  minutos: z
    .string()
    .trim()
    .refine(
      (s) => s === "" || (/^\d{1,4}$/.test(s) && +s >= 1 && +s <= 6000),
      "El tiempo estándar va de 1 a 6000 minutos.",
    ),
});

export const formularioCategoria = z.object({
  id: z.union([z.literal(""), z.uuid()]),
  nombre: z
    .string()
    .transform((s) => s.trim().replace(/\s+/g, " "))
    .pipe(
      z
        .string()
        .min(2, "Escribe el nombre de la categoría (2 a 60 caracteres).")
        .max(60, "Escribe el nombre de la categoría (2 a 60 caracteres)."),
    ),
  activo: z.enum(["si", "no"]).transform((v) => v === "si"),
});

type Cliente = Pick<SupabaseClient, "from">;

/** Lista completa de una plantilla, en orden. Vacía si la migración falta. */
export async function puntosChecklist(
  client: Cliente,
  plantilla: PlantillaChecklist,
): Promise<PuntoChecklist[]> {
  const { data, error } = await client
    .from("checklist_puntos")
    .select("id,plantilla,clave,etiqueta,orden,activo,base")
    .eq("plantilla", plantilla)
    .order("orden")
    .order("clave");
  const parsed = z.array(puntoChecklist).safeParse(data);
  return !error && parsed.success ? parsed.data : [];
}

/** Puntos agregados y activos de la revisión del acta (sin los 13 base). */
export async function puntosAdicionalesActa(
  client: Cliente,
): Promise<PuntoAdicional[]> {
  return (await puntosChecklist(client, "revision_acta"))
    .filter((p) => p.activo && !p.base)
    .map(({ clave, etiqueta }) => ({ clave, etiqueta }));
}
