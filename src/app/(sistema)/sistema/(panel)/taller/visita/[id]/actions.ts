"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  actaDesdeFormulario,
  valoresFormulario,
  type EstadoActa,
} from "@/lib/sistema/actas";
import { requireAccess } from "@/lib/sistema/auth";

export type EstadoCorreccion = { error: string; ok: string };
const texto = z.string().trim();

function mensaje(error: { code?: string; message: string }, otro: string) {
  return error.code === "22023" || error.code === "42501"
    ? `${error.message}.`
    : otro;
}

export async function editarCotizacion(
  _prev: EstadoCorreccion,
  form: FormData,
): Promise<EstadoCorreccion> {
  const { client } = await requireAccess();
  const datos = z
    .object({
      visita: z.uuid(),
      descripcion: texto.min(2).max(1000),
      subtotal: texto.regex(/^\d{1,10}(\.\d{1,2})?$/),
    })
    .safeParse(Object.fromEntries(form));
  if (!datos.success)
    return { error: "Revisa la descripción y el subtotal.", ok: "" };
  const { error } = await client.rpc("editar_cotizacion", {
    p_visita: datos.data.visita,
    p_descripcion: datos.data.descripcion,
    p_subtotal: datos.data.subtotal,
  });
  if (error)
    return {
      error: mensaje(error, "No se pudo corregir la cotización."),
      ok: "",
    };
  revalidatePath(`/sistema/taller/visita/${datos.data.visita}`);
  return { error: "", ok: "Cotización corregida." };
}

export async function retirarSinTrabajo(
  previo: EstadoActa,
  form: FormData,
): Promise<EstadoActa> {
  const { client } = await requireAccess();
  const valores = valoresFormulario(form);
  const fallo = (error: string) => ({
    error,
    valores,
    intento: previo.intento + 1,
  });
  const datos = z
    .object({
      visita: z.uuid(),
      motivo: texto.min(3).max(240),
      kilometraje: z.coerce.number().int().min(0).max(5_000_000),
    })
    .safeParse(valores);
  if (!datos.success)
    return fallo("Escribe el motivo y el kilometraje de salida.");
  const acta = actaDesdeFormulario(valores, "salida");
  if (!acta.ok) return fallo(acta.error);
  const { error } = await client.rpc("retirar_sin_trabajo", {
    p_visita: datos.data.visita,
    p_motivo: datos.data.motivo,
    p_kilometraje: datos.data.kilometraje,
    p_salida: acta.datos,
  });
  if (error) return fallo(mensaje(error, "No se pudo registrar el retiro."));
  revalidatePath(`/sistema/taller/visita/${datos.data.visita}`);
  redirect(`/sistema/taller/visita/${datos.data.visita}`);
}

/** Registra la revisión de un acta que se guardó sin ella (una sola vez). */
export async function completarActa(
  previo: EstadoActa,
  form: FormData,
): Promise<EstadoActa> {
  const { client } = await requireAccess();
  const valores = valoresFormulario(form);
  const fallo = (error: string) => ({
    error,
    valores,
    intento: previo.intento + 1,
  });
  const datos = z
    .object({ visita: z.uuid(), tipo: z.enum(["ingreso", "salida"]) })
    .safeParse(valores);
  if (!datos.success) return fallo("Acta no válida.");
  const acta = actaDesdeFormulario(valores, datos.data.tipo);
  if (!acta.ok) return fallo(acta.error);
  const { error } = await client.rpc("completar_acta", {
    p_visita: datos.data.visita,
    p_tipo: datos.data.tipo,
    p: acta.datos,
  });
  if (error) return fallo(mensaje(error, "No se pudo completar el acta."));
  revalidatePath(`/sistema/taller/visita/${datos.data.visita}`);
  redirect(`/sistema/taller/visita/${datos.data.visita}`);
}

/** El administrador autoriza entregar el vehículo sin venta o con saldo pendiente. */
export async function autorizarEntrega(
  _prev: EstadoCorreccion,
  form: FormData,
): Promise<EstadoCorreccion> {
  const { client } = await requireAccess(true);
  const datos = z
    .object({ visita: z.uuid(), motivo: texto.min(5).max(240) })
    .safeParse(Object.fromEntries(form));
  if (!datos.success)
    return {
      error: "Escribe el motivo de la autorización (5 a 240 caracteres).",
      ok: "",
    };
  const { error } = await client.rpc("autorizar_entrega", {
    p_visita: datos.data.visita,
    p_motivo: datos.data.motivo,
  });
  if (error)
    return {
      error: mensaje(error, "No se pudo autorizar la entrega."),
      ok: "",
    };
  revalidatePath(`/sistema/taller/visita/${datos.data.visita}`);
  return { error: "", ok: "Entrega autorizada." };
}
