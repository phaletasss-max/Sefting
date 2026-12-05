"use server";

import { revalidatePath } from "next/cache";
import { requireAccess } from "@/lib/sistema/auth";
import { vencimientosVehiculo } from "@/lib/sistema/vencimientos";

export type EstadoVencimientos = {
  error: string;
  ok: string;
  valores: Record<string, string> | null;
};

/** Registra el vencimiento del SOAT y de la revisión técnica (PT-27.5). */
export async function actualizarVencimientos(
  _prev: EstadoVencimientos,
  form: FormData,
): Promise<EstadoVencimientos> {
  const { client } = await requireAccess();
  const valores = Object.fromEntries(
    [...form.entries()].filter(
      (par): par is [string, string] => typeof par[1] === "string",
    ),
  );
  const datos = vencimientosVehiculo.safeParse(valores);
  if (!datos.success)
    return {
      error: datos.error.issues[0]?.message ?? "Revisa las fechas.",
      ok: "",
      valores,
    };
  const { error } = await client.rpc("actualizar_vencimientos_vehiculo", {
    p_id: datos.data.id,
    p_soat: datos.data.soat_vence,
    p_revision: datos.data.revision_tecnica_vence,
  });
  if (error)
    return {
      error:
        error.code === "22023" || error.code === "42501"
          ? `${error.message}.`
          : "No se pudieron guardar los vencimientos.",
      ok: "",
      valores,
    };
  revalidatePath(`/sistema/taller/vehiculo/${datos.data.id}`);
  revalidatePath("/sistema/taller");
  return { error: "", ok: "Vencimientos guardados.", valores: null };
}
