"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import type { EstadoOrden } from "./actions";

const texto = z.string().trim();
const minutos = texto.regex(/^\d{1,4}$/).transform(Number);

function valores(form: FormData) {
  return Object.fromEntries(
    [...form.entries()].filter(
      (par): par is [string, string] => typeof par[1] === "string",
    ),
  );
}

/** Mensaje de la base si es de validación o permiso; si no, el genérico. */
function mensaje(error: { code?: string; message: string }, otro: string) {
  return error.code === "22023" || error.code === "42501"
    ? `${error.message}.`
    : otro;
}

function resultado(
  previo: EstadoOrden,
  datos: Record<string, string>,
  error: string,
  ok = "",
): EstadoOrden {
  return {
    error,
    ok,
    valores: error ? datos : null,
    intento: previo.intento + 1,
  };
}

function refrescar(visita?: string) {
  if (visita) revalidatePath(`/sistema/taller/visita/${visita}`);
  revalidatePath("/sistema/taller");
}

/** Agrega una tarea a la orden: de un servicio del catálogo o libre. */
export async function agregarTareaOrden(
  previo: EstadoOrden,
  form: FormData,
): Promise<EstadoOrden> {
  const { client } = await requireAccess();
  const datos = valores(form);
  const parsed = z
    .object({
      visita: z.uuid(),
      orden: z.uuid(),
      producto: texto.max(80).default(""),
      descripcion: texto.max(240).default(""),
      mecanico: z.union([z.uuid(), z.literal("")]).default(""),
      minutos: z.union([minutos, z.literal("")]).default(""),
    })
    .safeParse(datos);
  if (
    !parsed.success ||
    (!parsed.data.producto &&
      (parsed.data.descripcion.length < 3 || parsed.data.minutos === ""))
  )
    return resultado(
      previo,
      datos,
      "Elige un servicio o escribe la tarea y sus minutos estándar.",
    );
  const { error } = await client.rpc("agregar_tarea_ot", {
    p_orden: parsed.data.orden,
    p_descripcion: parsed.data.descripcion || null,
    p_producto: parsed.data.producto || null,
    p_mecanico: parsed.data.mecanico || null,
    p_minutos: parsed.data.minutos === "" ? null : parsed.data.minutos,
  });
  if (error)
    return resultado(
      previo,
      datos,
      mensaje(error, "No se pudo agregar la tarea."),
    );
  refrescar(parsed.data.visita);
  return resultado(previo, datos, "", "Tarea agregada.");
}

/** Cambia el mecánico o los minutos estándar de una tarea abierta. */
export async function actualizarTareaOrden(
  previo: EstadoOrden,
  form: FormData,
): Promise<EstadoOrden> {
  const { client } = await requireAccess();
  const datos = valores(form);
  const parsed = z
    .object({
      visita: z.uuid(),
      tarea: z.uuid(),
      mecanico: z.union([z.uuid(), z.literal("")]).default(""),
      minutos,
    })
    .safeParse(datos);
  if (!parsed.success)
    return resultado(previo, datos, "Indica los minutos estándar (1 a 6000).");
  const { error } = await client.rpc("actualizar_tarea_ot", {
    p_tarea: parsed.data.tarea,
    p_mecanico: parsed.data.mecanico || null,
    p_minutos: parsed.data.minutos,
  });
  if (error)
    return resultado(
      previo,
      datos,
      mensaje(error, "No se pudo cambiar la tarea."),
    );
  refrescar(parsed.data.visita);
  return resultado(previo, datos, "", "Tarea actualizada.");
}

/** Anula una tarea mal registrada, con motivo. */
export async function anularTareaOrden(
  previo: EstadoOrden,
  form: FormData,
): Promise<EstadoOrden> {
  const { client } = await requireAccess();
  const datos = valores(form);
  const parsed = z
    .object({
      visita: z.uuid(),
      tarea: z.uuid(),
      motivo: texto.min(3).max(240),
    })
    .safeParse(datos);
  if (!parsed.success)
    return resultado(previo, datos, "Escribe el motivo de la anulación.");
  const { error } = await client.rpc("anular_tarea_ot", {
    p_tarea: parsed.data.tarea,
    p_motivo: parsed.data.motivo,
  });
  if (error)
    return resultado(
      previo,
      datos,
      mensaje(error, "No se pudo anular la tarea."),
    );
  refrescar(parsed.data.visita);
  return resultado(previo, datos, "", "Tarea anulada.");
}

/** Tiempo estándar de un servicio del catálogo (solo administración). */
export async function fijarTiempoEstandar(
  previo: EstadoOrden,
  form: FormData,
): Promise<EstadoOrden> {
  const { client } = await requireAccess(true);
  const datos = valores(form);
  const parsed = z
    .object({ producto: texto.min(1).max(80), minutos })
    .safeParse(datos);
  if (!parsed.success)
    return resultado(previo, datos, "Indica los minutos estándar (1 a 6000).");
  const { error } = await client.rpc("fijar_tiempo_estandar", {
    p_producto: parsed.data.producto,
    p_minutos: parsed.data.minutos,
  });
  if (error)
    return resultado(
      previo,
      datos,
      mensaje(error, "No se pudo guardar el tiempo estándar."),
    );
  revalidatePath("/sistema/taller/tiempos");
  return resultado(previo, datos, "", "Tiempo estándar guardado.");
}

/** Cronómetro del mecánico: iniciar, pausar o terminar una tarea (PT-22.2). */
export async function cronometroTarea(
  previo: EstadoOrden,
  form: FormData,
): Promise<EstadoOrden> {
  const { client } = await requireAccess();
  const datos = valores(form);
  const parsed = z
    .object({
      visita: z.uuid(),
      tarea: z.uuid(),
      accion: z.enum(["iniciar", "pausar", "terminar"]),
    })
    .safeParse(datos);
  if (!parsed.success)
    return resultado(previo, datos, "Elige iniciar, pausar o terminar.");
  const { error } = await client.rpc(`${parsed.data.accion}_tarea_ot`, {
    p_tarea: parsed.data.tarea,
  });
  if (error)
    return resultado(
      previo,
      datos,
      mensaje(error, "No se pudo registrar el tiempo."),
    );
  refrescar(parsed.data.visita);
  const ok = {
    iniciar: "Cronómetro iniciado.",
    pausar: "Cronómetro en pausa.",
    terminar: "Tarea terminada.",
  }[parsed.data.accion];
  return resultado(previo, datos, "", ok);
}

/** Costo por hora de mano de obra para el reporte de productividad (solo administración). */
export async function actualizarCostoHora(
  previo: EstadoOrden,
  form: FormData,
): Promise<EstadoOrden> {
  const { client } = await requireAccess(true);
  const datos = valores(form);
  const parsed = z
    .object({ costo: texto.regex(/^(\d{1,5}(\.\d{1,2})?)?$/) })
    .safeParse(datos);
  if (!parsed.success)
    return resultado(
      previo,
      datos,
      "Escribe el costo por hora en soles (hasta 2 decimales) o déjalo vacío.",
    );
  const { error } = await client.rpc("actualizar_costo_hora_taller", {
    p_costo: parsed.data.costo === "" ? null : parsed.data.costo,
  });
  if (error)
    return resultado(
      previo,
      datos,
      mensaje(error, "No se pudo guardar el costo por hora."),
    );
  revalidatePath("/sistema/taller/productividad");
  return resultado(previo, datos, "", "Costo por hora guardado.");
}
