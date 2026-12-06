/**
 * Permisos por acción (PT-12), sin dependencias de Next para probarlos.
 *
 * - La matriz vive en `permisos_rol` (rol × acción). Cada usuario lee las filas de su rol.
 * - Las funciones SQL conectadas cortan con «Acceso denegado» (42501) y dejan en `hint`
 *   `permiso:<acción>`. `registrarDenegado` lo lleva a la auditoría con
 *   `registrar_acceso_denegado`, en una transacción aparte, porque el rollback del error
 *   borraría cualquier registro hecho dentro de la función (PT-12.3).
 */
import type { SupabaseClient } from "@supabase/supabase-js";

type Cliente = Pick<SupabaseClient, "from" | "rpc">;
type ErrorRpc = { code?: string; hint?: string | null } | null | undefined;

const codigoAccion = /^[a-z]+\.[a-z]+$/;

/** Acción negada por la matriz, o null si el error es otro. */
export function accionDenegada(error: ErrorRpc): string | null {
  if (error?.code !== "42501" || !error.hint?.startsWith("permiso:"))
    return null;
  const accion = error.hint.slice("permiso:".length);
  return codigoAccion.test(accion) ? accion : null;
}

/** Deja en la auditoría un intento negado. Nunca cambia el error que ve el usuario. */
export async function registrarDenegado(client: Cliente, error: ErrorRpc) {
  const accion = accionDenegada(error);
  if (accion) await registrarIntento(client, accion);
}

export async function registrarIntento(client: Cliente, accion: string) {
  if (!codigoAccion.test(accion)) return;
  try {
    await client.rpc("registrar_acceso_denegado", { p_accion: accion });
  } catch {
    /* El registro es un rastro: si falla, el usuario igual recibe «Acceso denegado». */
  }
}

/** Acciones que el rol tiene permitidas hoy (el admin lee todas las filas: se filtra por rol). */
export async function permisosDe(client: Cliente, rol: string) {
  const { data } = await client
    .from("permisos_rol")
    .select("accion")
    .eq("rol", rol)
    .eq("permitido", true);
  return new Set((data ?? []).map((fila: { accion: string }) => fila.accion));
}

