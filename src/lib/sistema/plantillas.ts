import { z } from "zod";

/** Claves de las plantillas de mensaje (PT-26.1). La base no admite otras. */
export const clavesPlantilla = [
  "vehiculo_recibido",
  "cotizacion_lista",
  "avance",
  "listo_recoger",
  "recordatorio_mantenimiento",
] as const;
export type ClavePlantilla = (typeof clavesPlantilla)[number];

export const variablesPlantilla = [
  "cliente",
  "placa",
  "enlace",
  "total",
] as const;
export type VariablesMensaje = Partial<
  Record<(typeof variablesPlantilla)[number], string>
>;

/** Variables desconocidas en un cuerpo (la base aplica la misma regla). */
export function variablesInvalidas(cuerpo: string) {
  return [...cuerpo.matchAll(/\{([^{}]*)\}/g)]
    .map((m) => m[1])
    .filter((v) => !(variablesPlantilla as readonly string[]).includes(v));
}

export const formularioPlantilla = z.object({
  clave: z.enum(clavesPlantilla),
  cuerpo: z
    .string()
    .trim()
    .min(10, "El mensaje debe tener al menos 10 caracteres.")
    .max(1000, "El mensaje no puede pasar de 1000 caracteres.")
    .refine((c) => variablesInvalidas(c).length === 0, {
      message:
        "Solo se admiten las variables {cliente}, {placa}, {enlace} y {total}.",
    }),
});

export const plantillaMensaje = z.object({
  clave: z.enum(clavesPlantilla),
  nombre: z.string(),
  cuerpo: z.string(),
  actualizada: z.string(),
});
export type PlantillaMensaje = z.infer<typeof plantillaMensaje>;

/**
 * Reemplaza las variables con sus valores. Una variable sin valor se quita junto con los
 * espacios sobrantes, para que el cliente nunca reciba «{enlace}» literal.
 */
export function armarMensaje(cuerpo: string, valores: VariablesMensaje) {
  return cuerpo
    .replace(
      /\{(cliente|placa|enlace|total)\}/g,
      (_, v: keyof VariablesMensaje) => (valores[v] ?? "").trim(),
    )
    .replace(/[ \t]+([.,:;!?])/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/:\s*$/, ".")
    .trim();
}

/** Enlace wa.me para un celular guardado con prefijo 51 (PT-27.1). */
export function enlaceWhatsapp(
  celular: string | null | undefined,
  texto: string,
) {
  if (!celular || !/^519\d{8}$/.test(celular)) return null;
  return `https://wa.me/${celular}?text=${encodeURIComponent(texto)}`;
}
