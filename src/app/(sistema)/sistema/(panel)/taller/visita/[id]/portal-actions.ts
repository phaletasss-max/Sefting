"use server";

import { revalidatePath } from "next/cache";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import {
  generarTokenCliente,
  origenCliente,
} from "@/lib/sistema/enlace-cliente";
import { clavesPlantilla } from "@/lib/sistema/plantillas";

export type EstadoPortal = {
  error: string;
  enlace?: string;
  vence?: string;
  revocado?: boolean;
};

function refrescar(form: FormData) {
  const visita = z.uuid().safeParse(form.get("visita"));
  if (visita.success) revalidatePath("/sistema/taller/visita/" + visita.data);
}

/** PT-25.1 · Emite el enlace del portal de la orden. El token se muestra una sola vez. */
export async function emitirEnlacePortal(
  _prev: EstadoPortal,
  form: FormData,
): Promise<EstadoPortal> {
  const { client, profile } = await requireAccess();
  if (!["admin", "vendedor"].includes(profile.rol)) notFound();
  const orden = z.uuid().safeParse(form.get("orden"));
  if (!orden.success) return { error: "Solicitud inválida." };
  const origin = origenCliente(process.env.SEFTING_CLIENTE_ORIGIN);
  if (!origin || process.env.SEFTING_ENLACES_CLIENTE !== "1")
    return { error: "El dominio público del portal no está habilitado." };
  const { token, huella } = generarTokenCliente();
  const r = await client.rpc("emitir_enlace_portal_erp", {
    p_orden: orden.data,
    p_huella: huella,
  });
  if (r.error)
    return {
      error:
        r.error.code === "22023" || r.error.code === "42501"
          ? `${r.error.message}.`
          : "No se pudo emitir el enlace.",
    };
  refrescar(form);
  return { error: "", enlace: origin + "/o/" + token, vence: String(r.data) };
}

/** PT-25.3 · Revoca el enlace activo: deja de funcionar al instante. */
export async function revocarEnlacePortal(
  _prev: EstadoPortal,
  form: FormData,
): Promise<EstadoPortal> {
  const { client, profile } = await requireAccess();
  if (!["admin", "vendedor"].includes(profile.rol)) notFound();
  const orden = z.uuid().safeParse(form.get("orden"));
  if (!orden.success) return { error: "Solicitud inválida." };
  const r = await client.rpc("revocar_enlace_portal_erp", {
    p_orden: orden.data,
  });
  if (r.error) return { error: "No se pudo revocar el enlace." };
  refrescar(form);
  return { error: "", revocado: true };
}

/** PT-26.2 · Registra en la orden el mensaje abierto en WhatsApp. */
export async function registrarMensaje(
  orden: string,
  plantilla: string,
): Promise<{ error: string }> {
  const { client, profile } = await requireAccess();
  if (!["admin", "vendedor"].includes(profile.rol)) notFound();
  const d = z
    .object({ orden: z.uuid(), plantilla: z.enum(clavesPlantilla) })
    .safeParse({ orden, plantilla });
  if (!d.success) return { error: "Solicitud inválida." };
  const r = await client.rpc("registrar_mensaje_orden_erp", {
    p_orden: d.data.orden,
    p_plantilla: d.data.plantilla,
    p_canal: "whatsapp",
  });
  return {
    error: r.error ? "El mensaje se abrió, pero no quedó registrado." : "",
  };
}
