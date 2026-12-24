"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { mensajeBase } from "@/lib/sistema/regimen";

/** PT-34.3: el administrador miró la carpeta Enviados y dice si el correo salió. */
export async function revisarCorreo(
  _previo: { error?: string },
  form: FormData,
): Promise<{ error?: string }> {
  const { client } = await requireAccess(true);
  const d = z
    .object({ id: z.uuid(), salio: z.enum(["0", "1"]) })
    .safeParse(Object.fromEntries(form));
  if (!d.success) return { error: "Indica si el correo salió." };
  const { error } = await client.rpc("revisar_correo_erp", {
    p_id: d.data.id,
    p_salio: d.data.salio === "1",
  });
  if (error)
    return { error: mensajeBase(error, "No se pudo guardar la revisión.") };
  revalidatePath("/sistema/configuracion/correo/enviados");
  return {};
}
