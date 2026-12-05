"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";

export type EstadoAprobacion = { error: string; ok: string };

const texto = z.string().trim();
const mensaje = (
  error: { code?: string; message: string },
  otro: string,
): EstadoAprobacion => ({
  error:
    error.code === "22023" || error.code === "42501"
      ? `${error.message}.`
      : otro,
  ok: "",
});

/** Envía la orden a aprobación: bajo el tope se aprueba sola (PT-08.1). */
export async function enviarAprobacion(
  _prev: EstadoAprobacion,
  form: FormData,
): Promise<EstadoAprobacion> {
  const { client } = await requireAccess(true);
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) return { error: "Orden inválida.", ok: "" };
  const { data, error } = await client.rpc("enviar_compra_aprobacion", {
    p_compra: id.data,
  });
  if (error) return mensaje(error, "No se pudo enviar la orden a aprobación.");
  revalidatePath(`/sistema/compras/${id.data}`);
  return {
    error: "",
    ok:
      data === "aprobada"
        ? "Orden aprobada: no supera el tope de aprobación."
        : "Orden por aprobar: supera el tope y debe aprobarla un administrador.",
  };
}

export async function aprobarOrden(
  _prev: EstadoAprobacion,
  form: FormData,
): Promise<EstadoAprobacion> {
  const { client } = await requireAccess(true);
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success) return { error: "Orden inválida.", ok: "" };
  const { error } = await client.rpc("aprobar_compra_erp", {
    p_compra: id.data,
  });
  if (error) return mensaje(error, "No se pudo aprobar la orden.");
  revalidatePath(`/sistema/compras/${id.data}`);
  return { error: "", ok: "Orden aprobada." };
}

export async function devolverBorrador(
  _prev: EstadoAprobacion,
  form: FormData,
): Promise<EstadoAprobacion> {
  const { client } = await requireAccess(true);
  const datos = z
    .object({ id: z.uuid(), motivo: texto.min(3).max(240) })
    .safeParse(Object.fromEntries(form));
  if (!datos.success)
    return { error: "Escribe el motivo (3 a 240 caracteres).", ok: "" };
  const { error } = await client.rpc("devolver_compra_borrador", {
    p_compra: datos.data.id,
    p_motivo: datos.data.motivo,
  });
  if (error) return mensaje(error, "No se pudo devolver la orden a borrador.");
  revalidatePath(`/sistema/compras/${datos.data.id}`);
  return { error: "", ok: "Orden devuelta a borrador." };
}

export async function guardarTope(
  _prev: EstadoAprobacion,
  form: FormData,
): Promise<EstadoAprobacion> {
  const { client } = await requireAccess(true);
  const datos = z
    .object({
      tope: texto.regex(/^\d{1,10}(\.\d{1,2})?$/),
      motivo: texto.min(3).max(240),
    })
    .safeParse(Object.fromEntries(form));
  if (!datos.success)
    return {
      error:
        "Escribe el tope en soles (hasta dos decimales) y el motivo (3 a 240 caracteres).",
      ok: "",
    };
  const { error } = await client.rpc("guardar_tope_aprobacion_compra", {
    p_tope: datos.data.tope,
    p_motivo: datos.data.motivo,
  });
  if (error) return mensaje(error, "No se pudo guardar el tope.");
  revalidatePath("/sistema/compras");
  return { error: "", ok: "Tope de aprobación guardado." };
}
