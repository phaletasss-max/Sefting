"use server";

import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { denominaciones } from "@/lib/sistema/arqueo-caja";
import { rolesCaja } from "./datos";

/** Los errores de validación y acceso de la base ya vienen en español claro. */
function mensaje(error: { code?: string; message: string }, otro: string) {
  return error.code === "22023" || error.code === "42501"
    ? `${error.message}.`
    : otro;
}

const importe = z
  .string()
  .trim()
  .regex(/^\d{1,10}([.,]\d{1,2})?$/)
  .transform((value) => value.replace(",", "."));

export async function abrirTurno(_previous: { error: string }, form: FormData) {
  const { client, profile } = await requireAccess();
  if (!rolesCaja.includes(profile.rol)) notFound();
  const parsed = z
    .object({ id: z.uuid(), apertura: importe })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Revisa el efectivo de apertura." };
  const { error } = await client.rpc("abrir_turno_caja", {
    p_id: parsed.data.id,
    p_apertura: parsed.data.apertura,
  });
  if (error) {
    return {
      error:
        error.code === "22023"
          ? "No se pudo abrir el turno. Comprueba si ya tienes uno abierto."
          : "No se pudo confirmar la apertura. Puedes reintentar.",
    };
  }
  redirect(`/sistema/caja/${parsed.data.id}`);
}

export async function registrarMovimiento(
  _previous: { error: string },
  form: FormData,
) {
  const { client, profile } = await requireAccess();
  if (!rolesCaja.includes(profile.rol)) notFound();
  const parsed = z
    .object({
      id: z.uuid(),
      turno: z.uuid(),
      tipo: z.enum(["ingreso", "retiro"]),
      importe: importe.refine((value) => Number(value) > 0),
      concepto: z.string().trim().min(3).max(200),
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Revisa el importe y el concepto." };
  const { id, turno, tipo, importe: valor, concepto } = parsed.data;
  const { error } = await client.rpc("registrar_movimiento_caja", {
    p_id: id,
    p_turno: turno,
    p_tipo: tipo,
    p_importe: valor,
    p_concepto: concepto,
  });
  if (error) {
    return {
      error:
        error.code === "22023"
          ? "Revisa que el turno esté abierto y el retiro no supere el efectivo esperado."
          : "No se pudo confirmar el movimiento. Puedes reintentar.",
    };
  }
  redirect(`/sistema/caja/${turno}?movimiento=${id}#movimientos`);
}

export type EstadoArqueo = {
  error: string;
  valores?: Record<string, string>;
};

/** Cierra el turno con el conteo por denominación (PT-10.1). La base calcula y valida. */
export async function cerrarTurno(
  _previous: EstadoArqueo,
  form: FormData,
): Promise<EstadoArqueo> {
  const { client, profile } = await requireAccess();
  if (!rolesCaja.includes(profile.rol)) notFound();
  const valores = Object.fromEntries(
    [...form.entries()].map(([k, v]) => [k, String(v)]),
  );
  const cantidad = z
    .string()
    .trim()
    .regex(/^\d{0,8}$/);
  const parsed = z
    .object({
      id: z.uuid(),
      turno: z.uuid(),
      explicacion: z.string().trim().max(240),
      ...Object.fromEntries(
        denominaciones.map((d) => ["d_" + d, cantidad] as const),
      ),
    })
    .safeParse(valores);
  if (!parsed.success)
    return {
      error:
        "Escribe cantidades enteras de billetes y monedas (sin decimales ni signos).",
      valores,
    };
  const datos = parsed.data as Record<string, string>;
  const conteo = Object.fromEntries(
    denominaciones.map((d) => [
      (d / 100).toFixed(2),
      Number(datos["d_" + d] || "0"),
    ]),
  );
  const { error } = await client.rpc("cerrar_turno_caja_arqueo", {
    p_id: datos.id,
    p_turno: datos.turno,
    p_conteo: conteo,
    p_explicacion: datos.explicacion,
  });
  if (error)
    return {
      error: mensaje(
        error,
        "No se pudo confirmar el cierre. Puedes reintentar: no se cerrará dos veces.",
      ),
      valores,
    };
  redirect(`/sistema/caja/${datos.turno}?cerrado=1#arqueo`);
}

export type EstadoReapertura = { error: string; motivo?: string };

/** Reabre un turno cerrado hoy, con motivo (PT-10.2). Solo el administrador. */
export async function reabrirTurno(
  _previous: EstadoReapertura,
  form: FormData,
): Promise<EstadoReapertura> {
  const { client } = await requireAccess(true);
  const motivo = String(form.get("motivo") ?? "");
  const parsed = z
    .object({ turno: z.uuid(), motivo: z.string().trim().min(3).max(240) })
    .safeParse({ turno: form.get("turno"), motivo });
  if (!parsed.success)
    return {
      error: "Escribe el motivo de la reapertura (de 3 a 240 caracteres).",
      motivo,
    };
  const { error } = await client.rpc("reabrir_turno_caja", {
    p_turno: parsed.data.turno,
    p_motivo: parsed.data.motivo,
  });
  if (error)
    return {
      error: mensaje(error, "No se pudo confirmar la reapertura. Reintenta."),
      motivo,
    };
  redirect(`/sistema/caja/${parsed.data.turno}?reabierto=1#arqueo`);
}
