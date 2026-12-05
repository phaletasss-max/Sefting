"use server";

import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";

const id = z.uuid();
const texto = z.string().trim();
const importe = texto
  .regex(/^\d{1,10}(\.\d{1,2})?$/)
  .refine((valor) => Number(valor) > 0);

const mensaje = (error: { code?: string; message: string }, otro: string) =>
  error.code === "22023" || error.code === "42501" ? `${error.message}.` : otro;

export type ValoresCxp = {
  proveedor: string;
  acreedor: string;
  concepto: string;
  documento: string;
  emitida: string;
  vence: string;
  total: string;
};
export type EstadoCxp = { error: string; valores: ValoresCxp };

const cuenta = z.object({
  id,
  proveedor: z.union([id, z.literal("")]),
  acreedor: texto.max(120),
  concepto: texto.min(3).max(240),
  documento: texto.max(100),
  emitida: z.iso.date(),
  vence: z.iso.date(),
  total: importe,
});

/** Registra una cuenta por pagar sin compra, con su vencimiento (PT-08.4). */
export async function registrarCxpManual(
  _prev: EstadoCxp,
  form: FormData,
): Promise<EstadoCxp> {
  const { client } = await requireAccess(true);
  const valores: ValoresCxp = {
    proveedor: String(form.get("proveedor") ?? ""),
    acreedor: String(form.get("acreedor") ?? ""),
    concepto: String(form.get("concepto") ?? ""),
    documento: String(form.get("documento") ?? ""),
    emitida: String(form.get("emitida") ?? ""),
    vence: String(form.get("vence") ?? ""),
    total: String(form.get("total") ?? ""),
  };
  const datos = cuenta.safeParse({ ...valores, id: form.get("id") });
  if (!datos.success)
    return {
      error:
        "Revisa los datos: concepto de 3 a 240 caracteres, fechas de emisión y vencimiento, y total mayor que cero con hasta dos decimales.",
      valores,
    };
  if (!datos.data.proveedor && datos.data.acreedor.length < 2)
    return {
      error: "Elige un proveedor o escribe el nombre del acreedor.",
      valores,
    };
  if (datos.data.vence < datos.data.emitida)
    return {
      error: "El vencimiento no puede ser anterior a la emisión.",
      valores,
    };
  const { error } = await client.rpc("registrar_cxp_manual", {
    p_id: datos.data.id,
    p_proveedor: datos.data.proveedor || null,
    p_acreedor: datos.data.acreedor,
    p_concepto: datos.data.concepto,
    p_documento: datos.data.documento,
    p_emitida: datos.data.emitida,
    p_vence: datos.data.vence,
    p_total: datos.data.total,
  });
  if (error)
    return {
      error: mensaje(error, "No se pudo registrar la cuenta por pagar."),
      valores,
    };
  redirect(`/sistema/cxp?registrada=${datos.data.id}#manuales`);
}

export async function pagarCxpManual(_prev: { error: string }, form: FormData) {
  const { client, profile } = await requireAccess();
  if (!["admin", "caja"].includes(profile.rol)) notFound();
  const datos = z
    .object({
      id,
      cxp: id,
      importe,
      medio: z.enum(["efectivo", "transferencia", "tarjeta", "billetera"]),
      referencia: texto.max(100),
    })
    .safeParse(Object.fromEntries(form));
  if (!datos.success) return { error: "Revisa el importe y el medio de pago." };
  const { error } = await client.rpc("pagar_cxp_manual", {
    p_id: datos.data.id,
    p_cxp: datos.data.cxp,
    p_importe: datos.data.importe,
    p_medio: datos.data.medio,
    p_referencia: datos.data.referencia,
  });
  if (error)
    return {
      error: mensaje(
        error,
        "No se pudo registrar el pago. Puedes reintentar con este formulario.",
      ),
    };
  redirect(`/sistema/cxp?pagada=${datos.data.cxp}#manuales`);
}

export async function anularCxpManual(
  _prev: { error: string },
  form: FormData,
) {
  const { client } = await requireAccess(true);
  const datos = z
    .object({ id, motivo: texto.min(3).max(240) })
    .safeParse(Object.fromEntries(form));
  if (!datos.success)
    return { error: "Escribe el motivo de la anulación (3 a 240 caracteres)." };
  const { error } = await client.rpc("anular_cxp_manual", {
    p_cxp: datos.data.id,
    p_motivo: datos.data.motivo,
  });
  if (error)
    return { error: mensaje(error, "No se pudo anular la cuenta por pagar.") };
  redirect(`/sistema/cxp?estado=todas&anulada=${datos.data.id}#manuales`);
}
