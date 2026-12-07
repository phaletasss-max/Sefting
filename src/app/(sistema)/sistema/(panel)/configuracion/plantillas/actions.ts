"use server";

import { revalidatePath } from "next/cache";
import { requireAccess } from "@/lib/sistema/auth";
import { formularioPlantilla } from "@/lib/sistema/plantillas";

export type EstadoPlantilla = {
  error: string;
  ok: string;
  intento: number;
  cuerpo: string | null;
};

function mensaje(error: { code?: string; message: string }) {
  return error.code === "22023" || error.code === "42501"
    ? `${error.message}.`
    : "No se pudo guardar. Inténtalo de nuevo.";
}

export async function guardarPlantilla(
  prev: EstadoPlantilla,
  form: FormData,
): Promise<EstadoPlantilla> {
  const { client } = await requireAccess(true);
  const cuerpo = String(form.get("cuerpo") ?? "");
  const intento = prev.intento + 1;
  const d = formularioPlantilla.safeParse({
    clave: form.get("clave"),
    cuerpo,
  });
  if (!d.success)
    return {
      error: d.error.issues[0]?.message || "Revisa el mensaje.",
      ok: "",
      intento,
      cuerpo,
    };
  const { error } = await client.rpc("guardar_plantilla_mensaje", {
    p_clave: d.data.clave,
    p_cuerpo: d.data.cuerpo,
  });
  if (error) return { error: mensaje(error), ok: "", intento, cuerpo };
  revalidatePath("/sistema/configuracion/plantillas");
  return { error: "", ok: "Plantilla guardada.", intento, cuerpo: null };
}
