import "server-only";
import { notFound } from "next/navigation";
import { cache } from "react";
import { requireAccess, session } from "./auth";
import { permisosDe, registrarIntento } from "./permisos";

/** Permisos del usuario de esta solicitud (una sola lectura por render). */
export const misPermisos = cache(async () => {
  const state = await session();
  if (!state) return new Set<string>();
  return permisosDe(state.client, state.profile.rol);
});

/**
 * Como `requireAccess`, pero la puerta es la matriz rol × acción (PT-12). Si el rol no tiene
 * la acción, el intento queda en la auditoría y la solicitud termina como antes (404).
 * La base vuelve a verificar el permiso en la función SQL.
 */
export async function accesoAccion(accion: string) {
  const state = await requireAccess();
  if (!(await misPermisos()).has(accion)) {
    await registrarIntento(state.client, accion);
    notFound();
  }
  return state;
}
