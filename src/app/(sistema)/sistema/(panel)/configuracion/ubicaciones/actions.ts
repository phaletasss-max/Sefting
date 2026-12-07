"use server";

import { revalidatePath } from "next/cache";
import { requireAccess } from "@/lib/sistema/auth";
import { ubicacionFormulario } from "@/lib/sistema/ubicaciones";

export type EstadoUbicacion = { error: string; ok: string };

export async function guardarUbicacion(
  _prev: EstadoUbicacion,
  form: FormData,
): Promise<EstadoUbicacion> {
  const { client } = await requireAccess(true);
  const d = ubicacionFormulario.safeParse(Object.fromEntries(form));
  if (!d.success)
    return { error: "Revisa el nombre, estado y orden.", ok: "" };
  const { id, nombre, activo } = d.data;
  const { error } =
    d.data.tipo === "sede"
      ? await client.rpc("guardar_sede_erp", {
          p_id: id,
          p_nombre: nombre,
          p_activo: activo === "si",
        })
      : await client.rpc("guardar_bahia_erp", {
          p_id: id,
          p_nombre: nombre,
          p_orden: Number(d.data.orden),
          p_exclusiva: d.data.exclusiva === "si",
          p_activo: activo === "si",
        });
  if (error)
    return {
      error:
        error.code === "22023" || error.code === "42501"
          ? error.message
          : "No se pudo guardar la ubicación.",
      ok: "",
    };
  revalidatePath("/sistema/configuracion/ubicaciones");
  revalidatePath("/sistema/inventario/almacenes");
  revalidatePath("/sistema/taller", "layout");
  return { error: "", ok: "Ubicación guardada." };
}
