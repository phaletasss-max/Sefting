"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";

export type EstadoFusion = {
  error: string;
  ok: string;
  valores: Record<string, string> | null;
};

const datosFusion = z.object({
  conservar: z.uuid("Vuelve a abrir el cliente."),
  eliminar: z.uuid("Elige el cliente duplicado."),
  motivo: z
    .string()
    .trim()
    .min(3, "Escribe el motivo de la fusión (3 a 240 caracteres).")
    .max(240, "Escribe el motivo de la fusión (3 a 240 caracteres)."),
  confirmo: z.literal("si", {
    error:
      "Confirma que el duplicado quedará inactivo y su historial pasará a este cliente.",
  }),
});

/** Fusiona un cliente duplicado en el cliente abierto (PT-15.1, solo admin). */
export async function fusionarCliente(
  _prev: EstadoFusion,
  form: FormData,
): Promise<EstadoFusion> {
  const { client } = await requireAccess(true);
  const valores = Object.fromEntries(
    [...form.entries()].filter(
      (par): par is [string, string] => typeof par[1] === "string",
    ),
  );
  const datos = datosFusion.safeParse(valores);
  if (!datos.success)
    return {
      error: datos.error.issues[0]?.message ?? "Revisa el formulario.",
      ok: "",
      valores,
    };
  const d = datos.data;
  const { error } = await client.rpc("fusionar_clientes", {
    p_conservar: d.conservar,
    p_eliminar: d.eliminar,
    p_motivo: d.motivo,
  });
  if (error)
    return {
      error:
        error.code === "22023" || error.code === "42501"
          ? `${error.message}.`
          : "No se pudo fusionar los clientes.",
      ok: "",
      valores,
    };
  revalidatePath("/sistema/clientes");
  revalidatePath(`/sistema/clientes/${d.conservar}`);
  revalidatePath(`/sistema/clientes/${d.eliminar}`);
  return {
    error: "",
    ok: "Clientes fusionados. El historial del duplicado ya está en este cliente.",
    valores: null,
  };
}
