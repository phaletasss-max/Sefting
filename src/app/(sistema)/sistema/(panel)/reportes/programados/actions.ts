"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { adminClient } from "@/lib/sistema/admin";
import { requireAccess } from "@/lib/sistema/auth";
import { configCorreo } from "@/lib/sistema/correo-cotizacion";
import { mensajeBase } from "@/lib/sistema/regimen";
import {
  enviarReportesPendientes,
  nuevoPrograma,
} from "@/lib/sistema/reportes-programados";

export type EstadoPrograma = {
  error?: string;
  aviso?: string;
  valores?: { programa: string; destinatario: string };
};
const ruta = "/sistema/reportes/programados";

export async function programarReporte(
  _previo: EstadoPrograma,
  form: FormData,
): Promise<EstadoPrograma> {
  const { client } = await requireAccess(true);
  const valores = {
    programa: String(form.get("programa") ?? ""),
    destinatario: String(form.get("destinatario") ?? ""),
  };
  const d = nuevoPrograma.safeParse(Object.fromEntries(form));
  if (!d.success)
    return {
      error: d.error.issues[0]?.message ?? "Revisa los datos.",
      valores,
    };
  const { error } = await client.rpc("programar_reporte_erp", {
    p_id: d.data.id,
    p_reporte: d.data.reporte,
    p_frecuencia: d.data.frecuencia,
    p_destinatario: d.data.destinatario,
  });
  if (error)
    return {
      error: mensajeBase(error, "No se pudo programar el reporte."),
      valores,
    };
  revalidatePath(ruta);
  return { aviso: "Reporte programado." };
}

export async function activarReporte(
  _previo: EstadoPrograma,
  form: FormData,
): Promise<EstadoPrograma> {
  const { client } = await requireAccess(true);
  const d = z
    .object({ id: z.uuid(), activo: z.enum(["0", "1"]) })
    .safeParse(Object.fromEntries(form));
  if (!d.success) return { error: "Revisa los datos." };
  const { error } = await client.rpc("activar_reporte_programado_erp", {
    p_id: d.data.id,
    p_activo: d.data.activo === "1",
  });
  if (error)
    return { error: mensajeBase(error, "No se pudo cambiar el reporte.") };
  revalidatePath(ruta);
  return {};
}

/** Hace ahora lo mismo que la tarea diaria: útil para comprobar la conexión. */
export async function enviarAhora(): Promise<EstadoPrograma> {
  await requireAccess(true);
  const db = adminClient();
  if (!db) return { error: "Falta la clave de servicio en Vercel." };
  const r = await enviarReportesPendientes(db, configCorreo(process.env));
  revalidatePath(ruta);
  if (r.estado === "sin_correo")
    return { error: "El correo no está conectado. No se envió nada." };
  if (r.estado !== "listo")
    return { error: "No se pudo consultar qué reportes tocan hoy." };
  const problemas = r.fallidos + r.inciertos;
  const texto = `Enviados: ${r.enviados}. Sin novedades: ${r.omitidos}. Con problemas: ${problemas}.`;
  if (problemas) return { error: texto + " Revisa el historial." };
  return {
    aviso:
      r.enviados + r.omitidos
        ? texto
        : "Hoy no queda ningún reporte por enviar.",
  };
}
