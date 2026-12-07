"use server";

import { revalidatePath } from "next/cache";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";

/** PT-17.2 · Registra el recordatorio abierto en WhatsApp. */
export async function registrarAviso(
  mantenimiento: string,
): Promise<{ error: string }> {
  const { client, profile } = await requireAccess();
  if (!["admin", "vendedor"].includes(profile.rol)) notFound();
  const id = z.uuid().safeParse(mantenimiento);
  if (!id.success) return { error: "Solicitud inválida." };
  const r = await client.rpc("registrar_aviso_mantenimiento_erp", {
    p_mantenimiento: id.data,
    p_canal: "whatsapp",
  });
  if (r.error)
    return {
      error:
        r.error.code === "22023"
          ? `${r.error.message}.`
          : "El mensaje se abrió, pero el aviso no quedó registrado.",
    };
  revalidatePath("/sistema/taller/recordatorios");
  return { error: "" };
}
