"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import {
  loteCola,
  operacionCola,
  resultadoOperacion,
} from "@/lib/sistema/cola-sin-conexion";

export type ResultadoSincronizacion = {
  procesadas: string[];
  conflictos: { descripcion: string; mensaje: string }[];
  error: string;
};

/**
 * PT-30.2 · Envía en orden las operaciones guardadas sin señal. Se detiene en el primer error de
 * red o de la base: lo no procesado queda en el celular para el siguiente intento.
 */
export async function sincronizarOperaciones(
  entrada: unknown,
): Promise<ResultadoSincronizacion> {
  const { client, profile } = await requireAccess();
  const vacio = { procesadas: [], conflictos: [] };
  if (profile.rol !== "mecanico")
    return { ...vacio, error: "Solo el mecánico sincroniza su trabajo." };
  const ops = z.array(operacionCola).max(loteCola).safeParse(entrada);
  if (!ops.success)
    return { ...vacio, error: "Los cambios guardados no son válidos." };
  const r: ResultadoSincronizacion = {
    procesadas: [],
    conflictos: [],
    error: "",
  };
  for (const op of ops.data) {
    if (op.usuario !== profile.id) continue;
    if (op.tipo === "foto" && !op.fotos) continue;
    const { data, error } =
      op.tipo === "foto"
        ? await client.rpc("registrar_fotos_avance_erp", {
            p_operacion: op.id,
            p_orden: op.orden,
            p_fotos: op.fotos,
            p_momento: op.momento,
          })
        : await client.rpc("sincronizar_operacion_erp", {
            p_operacion: op.id,
            p_tipo: op.tipo,
            p_tarea: op.tarea,
            p_orden: op.orden,
            p_texto: op.texto,
            p_momento: op.momento,
          });
    const res = resultadoOperacion.safeParse(data);
    if (error || !res.success) {
      r.error = "No se pudieron enviar todos los cambios; se reintentará.";
      break;
    }
    r.procesadas.push(op.id);
    if (res.data.resultado === "conflicto")
      r.conflictos.push({
        descripcion: op.descripcion,
        mensaje: res.data.mensaje ?? "No se pudo aplicar.",
      });
  }
  if (r.procesadas.length) revalidatePath("/sistema/taller");
  return r;
}
