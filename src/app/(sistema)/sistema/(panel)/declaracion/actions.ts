"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { mensajeBase } from "@/lib/sistema/regimen";

export type EstadoTasa = { error: string; ok: string; valor: string };

/** Tasa del pago a cuenta de renta que indica el contador; vacía, se retira. */
export async function guardarTasaRenta(
  _prev: EstadoTasa,
  form: FormData,
): Promise<EstadoTasa> {
  const { client } = await requireAccess(true);
  const valor = String(form.get("tasa") ?? "").trim();
  const d = z
    .string()
    .regex(/^(\d{1,2}([.,]\d{1,2})?)?$/)
    .transform((s) => (s ? Number(s.replace(",", ".")) : null))
    .safeParse(valor);
  if (!d.success || (d.data ?? 0) > 30)
    return {
      error: "La tasa va de 0 a 30 %, con dos decimales como máximo.",
      ok: "",
      valor,
    };
  const { error } = await client.rpc("guardar_tasa_renta_erp", {
    p_tasa: d.data,
  });
  if (error)
    return {
      error: mensajeBase(error, "No se pudo guardar la tasa."),
      ok: "",
      valor,
    };
  revalidatePath("/sistema/declaracion");
  return { error: "", ok: "Tasa guardada.", valor };
}
