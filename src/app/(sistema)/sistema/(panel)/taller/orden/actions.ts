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
import { desdeFechaLocalLima } from "@/lib/sistema/orden-trabajo";

/** Control de calidad: todos los puntos activos, firmado por quien controla. */
export async function registrarControlCalidad(
  previo: EstadoOrden,
  form: FormData,
): Promise<EstadoOrden> {
  const { client } = await requireAccess();
  const datos = valores(form);
  const base = z
    .object({
      visita: z.uuid(),
      orden: z.uuid(),
      observacion: texto.max(500).default(""),
      firma: z.literal("si").optional(),
    })
    .safeParse(datos);
  const puntos = Object.keys(datos)
    .filter((k) => k.startsWith("punto_"))
    .map((k) => k.slice(6));
  const items = puntos.map((id) => ({
    punto_id: id,
    ok:
      datos["ok_" + id] === "si"
        ? true
        : datos["ok_" + id] === "no"
          ? false
          : null,
    nota: (datos["nota_" + id] ?? "").trim().slice(0, 300),
  }));
  if (!base.success || puntos.some((id) => !z.uuid().safeParse(id).success))
    return resultado(previo, datos, "Revisa los puntos del control.");
  if (items.some((i) => i.ok === null))
    return resultado(
      previo,
      datos,
      "Marca cada punto como conforme u observado.",
    );
  if (!base.data.firma)
    return resultado(
      previo,
      datos,
      "Confirma con tu firma que revisaste el vehículo.",
    );
  const { data, error } = await client.rpc("registrar_control_calidad", {
    p_orden: base.data.orden,
    p_items: items,
    p_observacion: base.data.observacion,
    p_firma: true,
  });
  if (error)
    return resultado(
      previo,
      datos,
      mensaje(error, "No se pudo registrar el control de calidad."),
    );
  refrescar(base.data.visita);
  return resultado(
    previo,
    datos,
    "",
    data === "aprobado"
      ? "Control aprobado: la orden quedó Terminada."
      : "Control observado: la orden volvió a reparación.",
  );
}

/** Guarda un punto de la plantilla de control de calidad (solo administración). */
export async function guardarPuntoCalidad(
  previo: EstadoOrden,
  form: FormData,
): Promise<EstadoOrden> {
  const { client } = await requireAccess(true);
  const datos = valores(form);
  const parsed = z
    .object({
      id: z.union([z.uuid(), z.literal("")]).default(""),
      descripcion: texto.min(3).max(160),
      orden: z.coerce.number().int().min(0).max(999),
      activo: z.literal("si").optional(),
    })
    .safeParse(datos);
  if (!parsed.success)
    return resultado(
      previo,
      datos,
      "Escribe el punto (3 a 160 caracteres) y su orden (0 a 999).",
    );
  const { error } = await client.rpc("guardar_punto_calidad", {
    p_id: parsed.data.id || null,
    p_descripcion: parsed.data.descripcion,
    p_orden: parsed.data.orden,
    p_activo: parsed.data.activo === "si",
  });
  if (error)
    return resultado(previo, datos, mensaje(error, "No se pudo guardar."));
  revalidatePath("/sistema/taller/calidad");
  return resultado(previo, datos, "", "Punto guardado.");
}

/** Registra una pieza retirada del vehículo. */
export async function registrarPiezaRetirada(
  previo: EstadoOrden,
  form: FormData,
): Promise<EstadoOrden> {
  const { client } = await requireAccess();
  const datos = valores(form);
  const parsed = z
    .object({
      visita: z.uuid(),
      orden: z.uuid(),
      descripcion: texto.min(2).max(240),
      cantidad: texto.regex(/^\d{1,4}(\.\d{1,3})?$/),
      unidad: texto.max(12).default(""),
      cliente_se_lleva: z.enum(["si", "no"]),
      observacion: texto.max(300).default(""),
    })
    .safeParse(datos);
  if (!parsed.success)
    return resultado(
      previo,
      datos,
      "Escribe la descripción, una cantidad mayor que cero y si el cliente se lleva la pieza.",
    );
  const { error } = await client.rpc("registrar_pieza_retirada", {
    p_orden: parsed.data.orden,
    p_descripcion: parsed.data.descripcion,
    p_cantidad: parsed.data.cantidad,
    p_unidad: parsed.data.unidad,
    p_cliente_se_lleva: parsed.data.cliente_se_lleva === "si",
    p_observacion: parsed.data.observacion,
  });
  if (error)
    return resultado(
      previo,
      datos,
      mensaje(error, "No se pudo registrar la pieza."),
    );
  refrescar(parsed.data.visita);
  return resultado(previo, datos, "", "Pieza registrada.");
}

/** Anula una pieza retirada mal registrada, con motivo. */
export async function anularPiezaRetirada(
  previo: EstadoOrden,
  form: FormData,
): Promise<EstadoOrden> {
  const { client } = await requireAccess();
  const datos = valores(form);
  const parsed = z
    .object({
      visita: z.uuid(),
      pieza: z.uuid(),
      motivo: texto.min(3).max(240),
    })
    .safeParse(datos);
  if (!parsed.success)
    return resultado(previo, datos, "Escribe el motivo (3 a 240 caracteres).");
  const { error } = await client.rpc("anular_pieza_retirada", {
    p_pieza: parsed.data.pieza,
    p_motivo: parsed.data.motivo,
  });
  if (error)
    return resultado(previo, datos, mensaje(error, "No se pudo anular."));
  refrescar(parsed.data.visita);
  return resultado(previo, datos, "", "Pieza anulada.");
}

/** Días de gracia para recoger un vehículo terminado (solo administración). */
export async function actualizarDiasGracia(
  previo: EstadoOrden,
  form: FormData,
): Promise<EstadoOrden> {
  const { client } = await requireAccess(true);
  const datos = valores(form);
  const parsed = z
    .object({ dias: z.coerce.number().int().min(0).max(60) })
    .safeParse(datos);
  if (!parsed.success)
    return resultado(previo, datos, "Los días de gracia van de 0 a 60.");
  const { error } = await client.rpc("actualizar_parametros_taller", {
    p_dias_gracia: parsed.data.dias,
  });
  if (error)
    return resultado(
      previo,
      datos,
      mensaje(error, "No se pudieron guardar los días de gracia."),
    );
  revalidatePath("/sistema/taller");
  return resultado(previo, datos, "", "Días de gracia guardados.");
}

/** Agrega una nota a la línea de tiempo de la orden. */
export async function agregarNotaOrden(
  previo: EstadoOrden,
  form: FormData,
): Promise<EstadoOrden> {
  const { client } = await requireAccess();
  const datos = valores(form);
  const parsed = z
    .object({
      visita: z.uuid(),
      orden: z.uuid(),
      nota: texto.min(2).max(500),
    })
    .safeParse(datos);
  if (!parsed.success)
    return resultado(previo, datos, "Escribe una nota de 2 a 500 caracteres.");
  const { error } = await client.rpc("agregar_nota_ot", {
    p_orden: parsed.data.orden,
    p_nota: parsed.data.nota,
  });
  if (error)
    return resultado(
      previo,
      datos,
      mensaje(error, "No se pudo guardar la nota."),
    );
  refrescar(parsed.data.visita);
  return resultado(previo, datos, "", "Nota agregada.");
}

/** Asigna los mecánicos de la orden y su responsable. */
export async function asignarMecanicosOrden(
  previo: EstadoOrden,
  form: FormData,
): Promise<EstadoOrden> {
  const { client } = await requireAccess();
  const datos = valores(form);
  const mecanicos = form
    .getAll("mecanicos")
    .filter((x): x is string => typeof x === "string");
  const parsed = z
    .object({
      visita: z.uuid(),
      orden: z.uuid(),
      responsable: z.union([z.uuid(), z.literal("")]).default(""),
      mecanicos: z.array(z.uuid()).max(6),
    })
    .safeParse({ ...datos, mecanicos });
  if (!parsed.success)
    return resultado(
      previo,
      datos,
      "Elige hasta 6 mecánicos y su responsable.",
    );
  const { error } = await client.rpc("asignar_mecanicos_ot", {
    p_orden: parsed.data.orden,
    p_mecanicos: parsed.data.mecanicos,
    p_responsable: parsed.data.responsable || null,
  });
  if (error)
    return resultado(
      previo,
      datos,
      mensaje(error, "No se pudo asignar a los mecánicos."),
    );
  refrescar(parsed.data.visita);
  return resultado(previo, datos, "", "Mecánicos asignados.");
}

/** Bahía o ubicación del vehículo y fecha prometida al cliente. */
export async function ubicarOrden(
  previo: EstadoOrden,
  form: FormData,
): Promise<EstadoOrden> {
  const { client } = await requireAccess();
  const datos = valores(form);
  const parsed = z
    .object({
      visita: z.uuid(),
      orden: z.uuid(),
      bahia: z.union([z.uuid(), z.literal("")]).default(""),
      fecha_prometida: z.string().default(""),
    })
    .safeParse(datos);
  const fecha = parsed.success
    ? parsed.data.fecha_prometida
      ? desdeFechaLocalLima(parsed.data.fecha_prometida)
      : ""
    : null;
  if (!parsed.success || fecha === null)
    return resultado(previo, datos, "Revisa la bahía y la fecha prometida.");
  const { error } = await client.rpc("ubicar_ot", {
    p_orden: parsed.data.orden,
    p_bahia: parsed.data.bahia || null,
    p_fecha_prometida: fecha || null,
  });
  if (error)
    return resultado(
      previo,
      datos,
      mensaje(error, "No se pudo guardar la ubicación."),
    );
  refrescar(parsed.data.visita);
  return resultado(previo, datos, "", "Ubicación y fecha guardadas.");
}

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
