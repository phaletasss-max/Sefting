"use server";

import { revalidatePath } from "next/cache";
import { requireAccess } from "@/lib/sistema/auth";
import { cambioPermisos, registrarDenegado } from "@/lib/sistema/permisos";

export type EstadoPermiso = {
  error: string;
  ok: string;
  intento: number;
  /** Lo marcado en el intento con error, para no perderlo. */
  valores: { roles: string[]; motivo: string } | null;
};

export async function guardarPermisos(
  prev: EstadoPermiso,
  form: FormData,
): Promise<EstadoPermiso> {
  const { client } = await requireAccess(true);
  const intento = prev.intento + 1;
  const valores = {
    roles: form.getAll("rol").map(String),
    motivo: String(form.get("motivo") ?? ""),
  };
  const datos = cambioPermisos.safeParse({
    accion: form.get("accion"),
    ...valores,
  });
  if (!datos.success)
    return {
      error:
        datos.error.issues.find((issue) => issue.path[0] === "motivo")
          ?.message ?? "Revisa los roles marcados.",
      ok: "",
      intento,
      valores,
    };
  const { data, error } = await client.rpc("guardar_permisos_accion", {
    p_accion: datos.data.accion,
    p_roles: datos.data.roles,
    p_motivo: datos.data.motivo,
  });
  if (error) {
    await registrarDenegado(client, error);
    return {
      error:
        error.code === "22023" || error.code === "42501"
          ? `${error.message}.`
          : "No se pudo guardar el cambio. Reintenta.",
      ok: "",
      intento,
      valores,
    };
  }
  revalidatePath("/sistema/seguridad/permisos");
  return {
    error: "",
    ok:
      data === 0
        ? "Sin cambios: los roles marcados ya tenían ese permiso."
        : "Permiso actualizado. Rige desde ahora.",
    intento,
    valores: null,
  };
}
