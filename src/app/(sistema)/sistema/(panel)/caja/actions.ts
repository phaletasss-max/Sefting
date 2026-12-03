"use server";

import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { rolesCaja } from "./datos";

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

export async function cerrarTurno(
  _previous: { error: string },
  form: FormData,
) {
  const { client, profile } = await requireAccess();
  if (!rolesCaja.includes(profile.rol)) notFound();
  const parsed = z
    .object({ turno: z.uuid(), contado: importe })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Revisa el efectivo contado." };
  const { error } = await client.rpc("cerrar_turno_caja", {
    p_turno: parsed.data.turno,
    p_efectivo_contado: parsed.data.contado,
  });
  if (error) {
    return {
      error:
        error.code === "22023"
          ? "El cierre no se guardó. Revisa si el turno ya está cerrado."
          : "No se pudo confirmar el cierre. Puedes reintentar.",
    };
  }
  redirect(`/sistema/caja/${parsed.data.turno}?cerrado=1#arqueo`);
}
