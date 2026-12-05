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

/** Resultado de un formulario de la orden de trabajo: conserva lo escrito si falla. */
export type EstadoOrden = {
  error: string;
  ok: string;
  valores: Record<string, string> | null;
  intento: number;
};

const texto = z.string().trim();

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

function refrescar(visita: string) {
  revalidatePath(`/sistema/taller/visita/${visita}`);
  revalidatePath("/sistema/taller");
}

/** Corrige el motivo de ingreso y los problemas que reporta el cliente. */
export async function actualizarIngresoOrden(
  previo: EstadoOrden,
  form: FormData,
): Promise<EstadoOrden> {
  const { client } = await requireAccess();
  const datos = valores(form);
  const parsed = z
    .object({
      visita: z.uuid(),
      orden: z.uuid(),
      motivo_ingreso: texto.min(3).max(500),
      problemas_reportados: texto.max(2000).default(""),
    })
    .safeParse(datos);
  if (!parsed.success)
    return resultado(
      previo,
      datos,
      "Escribe el motivo de ingreso (3 a 500 caracteres) y hasta 2000 caracteres de problemas.",
    );
  const { error } = await client.rpc("actualizar_ingreso_ot", {
    p_orden: parsed.data.orden,
    p_motivo: parsed.data.motivo_ingreso,
    p_problemas: parsed.data.problemas_reportados,
  });
  if (error)
    return resultado(
      previo,
      datos,
      mensaje(error, "No se pudo guardar el motivo de ingreso."),
    );
  refrescar(parsed.data.visita);
  return resultado(previo, datos, "", "Motivo de ingreso guardado.");
}

/** Cambia el estado propio de la orden (diagnóstico, repuestos, control de calidad…). */
export async function cambiarEstadoOrden(
  previo: EstadoOrden,
  form: FormData,
): Promise<EstadoOrden> {
  const { client } = await requireAccess();
  const datos = valores(form);
  const parsed = z
    .object({
      visita: z.uuid(),
      orden: z.uuid(),
      estado: z.enum([
        "en_diagnostico",
        "esperando_repuestos",
        "en_reparacion",
        "control_calidad",
        "terminado",
      ]),
      nota: texto.max(500).default(""),
    })
    .safeParse(datos);
  if (!parsed.success)
    return resultado(previo, datos, "Revisa el estado y la nota (hasta 500).");
  const { error } = await client.rpc("cambiar_estado_ot", {
    p_orden: parsed.data.orden,
    p_estado: parsed.data.estado,
    p_nota: parsed.data.nota,
  });
  if (error)
    return resultado(
      previo,
      datos,
      mensaje(error, "No se pudo cambiar el estado de la orden."),
    );
  refrescar(parsed.data.visita);
  return resultado(previo, datos, "", "Estado actualizado.");
}

/** Cancela la orden con su motivo. */
export async function cancelarOrden(
  previo: EstadoOrden,
  form: FormData,
): Promise<EstadoOrden> {
  const { client } = await requireAccess();
  const datos = valores(form);
  const parsed = z
    .object({
      visita: z.uuid(),
      orden: z.uuid(),
      motivo: texto.min(3).max(240),
    })
    .safeParse(datos);
  if (!parsed.success)
    return resultado(
      previo,
      datos,
      "Escribe el motivo de la cancelación (3 a 240 caracteres).",
    );
  const { error } = await client.rpc("cancelar_ot", {
    p_orden: parsed.data.orden,
    p_motivo: parsed.data.motivo,
  });
  if (error)
    return resultado(
      previo,
      datos,
      mensaje(error, "No se pudo cancelar la orden."),
    );
  refrescar(parsed.data.visita);
  return resultado(previo, datos, "", "Orden cancelada.");
}

/** Salida del vehículo de una orden cancelada, con su acta de salida. */
export async function retirarVehiculoCancelado(
  previo: EstadoActa,
  form: FormData,
): Promise<EstadoActa> {
  const { client } = await requireAccess();
  const datos = valoresFormulario(form);
  const fallo = (error: string) => ({
    error,
    valores: datos,
    intento: previo.intento + 1,
  });
  const parsed = z
    .object({
      visita: z.uuid(),
      kilometraje: z.coerce.number().int().min(0).max(5_000_000),
    })
    .safeParse(datos);
  if (!parsed.success) return fallo("Revisa el kilometraje de salida.");
  const acta = actaDesdeFormulario(datos, "salida");
  if (!acta.ok) return fallo(acta.error);
  const { error } = await client.rpc("retirar_vehiculo_cancelado", {
    p_visita: parsed.data.visita,
    p_kilometraje: parsed.data.kilometraje,
    p_salida: acta.datos,
  });
  if (error) return fallo(mensaje(error, "No se pudo registrar la salida."));
  refrescar(parsed.data.visita);
  redirect(`/sistema/taller/visita/${parsed.data.visita}`);
}
