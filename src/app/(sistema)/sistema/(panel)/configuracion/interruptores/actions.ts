"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { nombresInterruptor } from "./datos";

export type EstadoInterruptor = {
  error: string;
  ok: string;
  intento: number;
  motivo: string;
};

const cambio = z.object({
  interruptor: z.enum(nombresInterruptor),
  habilitado: z.enum(["si", "no"]),
  motivo: z
    .string()
    .trim()
    .min(5, "Escribe el motivo del cambio (mínimo 5 caracteres).")
    .max(240, "El motivo admite hasta 240 caracteres."),
});

/** Habilita o deshabilita una función operativa (solo administración, con motivo). */
export async function cambiarInterruptor(
  prev: EstadoInterruptor,
  form: FormData,
): Promise<EstadoInterruptor> {
  const { client } = await requireAccess(true);
  const intento = prev.intento + 1;
  const motivo = String(form.get("motivo") ?? "");
  const d = cambio.safeParse({
    interruptor: form.get("interruptor"),
    habilitado: form.get("habilitado"),
    motivo,
  });
  if (!d.success)
    return {
      error: d.error.issues[0]?.message || "Revisa el cambio.",
      ok: "",
      intento,
      motivo,
    };
  const { error } = await client.rpc("cambiar_interruptor_erp", {
    p_interruptor: d.data.interruptor,
    p_habilitado: d.data.habilitado === "si",
    p_motivo: d.data.motivo,
  });
  if (error)
    return {
      error:
        error.code === "22023" || error.code === "42501"
          ? `${error.message}.`
          : "No se pudo guardar el cambio. Vuelve a intentarlo.",
      ok: "",
      intento,
      motivo,
    };
  revalidatePath("/sistema/configuracion/interruptores");
  return {
    error: "",
    ok:
      d.data.habilitado === "si"
        ? "Función habilitada."
        : "Función deshabilitada.",
    intento,
    motivo: "",
  };
}
