"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";

export async function guardarRegimen(
  _prev: { error: string; ok: string },
  form: FormData,
) {
  const { client } = await requireAccess(true);
  const regimen = z
    .enum(["NRUS", "RER", "RMT", "GENERAL"])
    .safeParse(form.get("regimen"));
  if (!regimen.success) return { error: "Elige un régimen válido.", ok: "" };
  const { error } = await client.rpc("actualizar_regimen_tributario", {
    p_regimen: regimen.data,
  });
  if (error)
    return {
      error:
        error.code === "22023"
          ? error.message
          : "No se pudo guardar el régimen tributario.",
      ok: "",
    };
  revalidatePath("/sistema");
  return { error: "", ok: "Régimen actualizado." };
}
