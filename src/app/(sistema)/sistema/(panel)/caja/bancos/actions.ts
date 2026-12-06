"use server";

import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { rolesCaja } from "../datos";

export type EstadoBanco = { error: string; valores?: Record<string, string> };

/** Los errores de validación y acceso de la base ya vienen en español claro. */
function mensaje(error: { code?: string; message: string }, otro: string) {
  return error.code === "22023" || error.code === "42501"
    ? `${error.message}.`
    : otro;
}
const valoresDe = (form: FormData) =>
  Object.fromEntries(
    [...form.entries()]
      .filter(([, v]) => typeof v === "string")
      .map(([k, v]) => [k, String(v)]),
  );
const importe = z
  .string()
  .trim()
  .regex(
    /^\d{1,10}([.,]\d{1,2})?$/,
    "Escribe un importe con hasta dos decimales.",
  )
  .transform((v) => v.replace(",", "."));
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Indica la fecha.");
const mediosCuenta = ["transferencia", "tarjeta", "yape", "plin"] as const;

/** Alta o edición de una cuenta bancaria (solo admin). */
export async function guardarCuenta(
  _previo: EstadoBanco,
  form: FormData,
): Promise<EstadoBanco> {
  const { client } = await requireAccess(true);
  const medios = form
    .getAll("medios_cobro")
    .map(String)
    .filter((m): m is (typeof mediosCuenta)[number] =>
      (mediosCuenta as readonly string[]).includes(m),
    );
  const valores = { ...valoresDe(form), medios_cobro: medios.join(",") };
  const datos = z
    .object({
      id: z.uuid(),
      banco: z.string().trim().min(2).max(80),
      nombre: z.string().trim().min(2).max(80),
      numero: z
        .string()
        .trim()
        .regex(/^[0-9][0-9 -]{3,38}[0-9]$/, "Revisa el número de cuenta."),
      cci: z
        .string()
        .trim()
        .regex(/^([0-9]{20})?$/, "El CCI debe tener 20 dígitos."),
      saldo_inicial: z
        .string()
        .trim()
        .regex(/^-?\d{1,10}([.,]\d{1,2})?$/, "Revisa el saldo inicial.")
        .transform((v) => v.replace(",", ".")),
      fecha_saldo_inicial: fecha,
      activa: z.enum(["si", "no"]),
      motivo_desactivacion: z.string().trim().max(240),
    })
    .safeParse(valores);
  if (!datos.success)
    return {
      error:
        datos.error.issues[0]?.message ??
        "Revisa los datos de la cuenta bancaria.",
      valores,
    };
  const { id, activa, ...resto } = datos.data;
  const { error } = await client.rpc("guardar_cuenta_bancaria", {
    p_id: id,
    p_datos: { ...resto, activa: activa === "si", medios_cobro: medios },
  });
  if (error)
    return {
      error: mensaje(error, "No se pudo guardar la cuenta. Reintenta."),
      valores,
    };
  redirect(`/sistema/caja/bancos?cuenta=${id}&guardada=1`);
}

/** Depósito del efectivo del turno a una cuenta (caja o admin, en su turno abierto). */
export async function depositarCaja(
  _previo: EstadoBanco,
  form: FormData,
): Promise<EstadoBanco> {
  const { client, profile } = await requireAccess();
  if (!rolesCaja.includes(profile.rol)) notFound();
  const valores = valoresDe(form);
  const datos = z
    .object({
      id: z.uuid(),
      turno: z.uuid(),
      cuenta: z.uuid("Elige la cuenta de destino."),
      importe: importe.refine(
        (v) => Number(v) > 0,
        "El importe debe ser mayor que cero.",
      ),
      operacion: z
        .string()
        .trim()
        .min(1, "Escribe el número de operación del depósito.")
        .max(100),
    })
    .safeParse(valores);
  if (!datos.success)
    return {
      error: datos.error.issues[0]?.message ?? "Revisa el depósito.",
      valores,
    };
  const { error } = await client.rpc("depositar_caja_banco", {
    p_id: datos.data.id,
    p_turno: datos.data.turno,
    p_cuenta: datos.data.cuenta,
    p_importe: datos.data.importe,
    p_operacion: datos.data.operacion,
  });
  if (error)
    return {
      error: mensaje(error, "No se pudo confirmar el depósito. Reintenta."),
      valores,
    };
  redirect(`/sistema/caja/${datos.data.turno}?deposito=1#movimientos`);
}

/** Ingreso o egreso manual (comisión, interés, ajuste). Solo admin. */
export async function registrarMovimientoBanco(
  _previo: EstadoBanco,
  form: FormData,
): Promise<EstadoBanco> {
  const { client } = await requireAccess(true);
  const valores = valoresDe(form);
  const datos = z
    .object({
      id: z.uuid(),
      cuenta: z.uuid(),
      tipo: z.enum(["ingreso", "egreso"]),
      fecha,
      importe: importe.refine(
        (v) => Number(v) > 0,
        "El importe debe ser mayor que cero.",
      ),
      concepto: z.string().trim().min(3, "Escribe el concepto.").max(200),
      operacion: z.string().trim().max(100),
    })
    .safeParse(valores);
  if (!datos.success)
    return {
      error: datos.error.issues[0]?.message ?? "Revisa el movimiento.",
      valores,
    };
  const d = datos.data;
  const { error } = await client.rpc("registrar_movimiento_banco", {
    p_id: d.id,
    p_cuenta: d.cuenta,
    p_tipo: d.tipo,
    p_fecha: d.fecha,
    p_importe: d.importe,
    p_concepto: d.concepto,
    p_operacion: d.operacion,
  });
  if (error)
    return {
      error: mensaje(error, "No se pudo registrar el movimiento. Reintenta."),
      valores,
    };
  redirect(
    `/sistema/caja/bancos?cuenta=${d.cuenta}&mes=${d.fecha.slice(0, 7)}`,
  );
}

/** Lleva a una cuenta un cobro o pago que no fue en efectivo. Solo admin. */
export async function vincularOperacion(
  _previo: EstadoBanco,
  form: FormData,
): Promise<EstadoBanco> {
  const { client } = await requireAccess(true);
  const valores = valoresDe(form);
  const datos = z
    .object({
      id: z.uuid(),
      cuenta: z.uuid("Elige la cuenta."),
      origen: z.enum(["cobro", "pago_compra", "pago_cxp"]),
      operacion: z.uuid(),
    })
    .safeParse(valores);
  if (!datos.success)
    return { error: "Elige la cuenta a la que llegó la operación.", valores };
  const { error } = await client.rpc("vincular_operacion_banco", {
    p_id: datos.data.id,
    p_cuenta: datos.data.cuenta,
    p_origen: datos.data.origen,
    p_origen_id: datos.data.operacion,
  });
  if (error)
    return {
      error: mensaje(error, "No se pudo vincular la operación. Reintenta."),
      valores,
    };
  redirect(`/sistema/caja/bancos?cuenta=${datos.data.cuenta}#pendientes`);
}

/** Anula un movimiento con motivo (no se borra). Solo admin. */
export async function anularMovimientoBanco(
  _previo: EstadoBanco,
  form: FormData,
): Promise<EstadoBanco> {
  const { client } = await requireAccess(true);
  const valores = valoresDe(form);
  const datos = z
    .object({
      id: z.uuid(),
      volver: z.string().regex(/^\/sistema\/caja\/bancos(\?[\w=&%-]*)?$/),
      motivo: z
        .string()
        .trim()
        .min(3, "Escribe el motivo de la anulación (de 3 a 240 caracteres).")
        .max(240),
    })
    .safeParse(valores);
  if (!datos.success)
    return {
      error: datos.error.issues[0]?.message ?? "Revisa el motivo.",
      valores,
    };
  const { error } = await client.rpc("anular_movimiento_banco", {
    p_id: datos.data.id,
    p_motivo: datos.data.motivo,
  });
  if (error)
    return {
      error: mensaje(error, "No se pudo anular el movimiento. Reintenta."),
      valores,
    };
  redirect(datos.data.volver);
}

/** Marca o desmarca un movimiento como visto en el extracto. Solo admin. */
export async function marcarConciliado(form: FormData) {
  const { client } = await requireAccess(true);
  const datos = z
    .object({
      id: z.uuid(),
      conciliado: z.enum(["si", "no"]),
      volver: z.string().regex(/^\/sistema\/caja\/bancos(\?[\w=&%-]*)?$/),
    })
    .safeParse(Object.fromEntries(form));
  if (!datos.success) return;
  await client.rpc("marcar_movimiento_conciliado", {
    p_id: datos.data.id,
    p_conciliado: datos.data.conciliado === "si",
  });
  redirect(datos.data.volver);
}

/** Conciliación de un mes: saldo del extracto contra el del sistema. Solo admin. */
export async function registrarConciliacion(
  _previo: EstadoBanco,
  form: FormData,
): Promise<EstadoBanco> {
  const { client } = await requireAccess(true);
  const valores = valoresDe(form);
  const datos = z
    .object({
      id: z.uuid(),
      cuenta: z.uuid(),
      mes: z.string().regex(/^\d{4}-\d{2}$/, "Indica el mes."),
      saldo: z
        .string()
        .trim()
        .regex(/^-?\d{1,10}([.,]\d{1,2})?$/, "Revisa el saldo del extracto.")
        .transform((v) => v.replace(",", ".")),
      observacion: z.string().trim().max(240),
    })
    .safeParse(valores);
  if (!datos.success)
    return {
      error: datos.error.issues[0]?.message ?? "Revisa la conciliación.",
      valores,
    };
  const d = datos.data;
  const { error } = await client.rpc("registrar_conciliacion_banco", {
    p_id: d.id,
    p_cuenta: d.cuenta,
    p_mes: d.mes + "-01",
    p_saldo_extracto: d.saldo,
    p_observacion: d.observacion,
  });
  if (error)
    return {
      error: mensaje(error, "No se pudo registrar la conciliación. Reintenta."),
      valores,
    };
  redirect(`/sistema/caja/bancos?cuenta=${d.cuenta}&mes=${d.mes}#conciliacion`);
}
