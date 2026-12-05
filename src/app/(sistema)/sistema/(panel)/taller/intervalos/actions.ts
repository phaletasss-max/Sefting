"use server";

import { revalidatePath } from "next/cache";
import { requireAccess } from "@/lib/sistema/auth";
import { intervaloMantenimiento } from "@/lib/sistema/mantenimiento-propuesta";

export type EstadoIntervalo = {
  error: string;
  ok: string;
  valores: Record<string, string> | null;
};

/** Crea o corrige un intervalo de mantenimiento (solo admin, PT-17.1). */
export async function guardarIntervalo(
  _prev: EstadoIntervalo,
  form: FormData,
): Promise<EstadoIntervalo> {
  const { client } = await requireAccess(true);
  const valores = Object.fromEntries(
    [...form.entries()].filter(
      (par): par is [string, string] => typeof par[1] === "string",
    ),
  );
  const datos = intervaloMantenimiento.safeParse(valores);
  if (!datos.success)
    return {
      error:
        datos.error.issues[0]?.message ??
        "Revisa el servicio, la palabra clave y el intervalo.",
      ok: "",
      valores,
    };
  const d = datos.data;
  const { error } = await client.rpc("guardar_intervalo_mantenimiento", {
    p_id: d.id,
    p_servicio: d.servicio,
    p_palabra_clave: d.palabra_clave,
    p_km: d.km,
    p_meses: d.meses,
    p_activo: d.activo === "si",
  });
  if (error)
    return {
      error:
        error.code === "22023" || error.code === "42501"
          ? `${error.message}.`
          : "No se pudo guardar el intervalo.",
      ok: "",
      valores,
    };
  revalidatePath("/sistema/taller/intervalos");
  return { error: "", ok: "Intervalo guardado.", valores: null };
}
