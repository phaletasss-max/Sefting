"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { mensajeBase, primerError } from "@/lib/sistema/adelantos";
import {
  formularioCobroMoneda,
  formularioTipoCambio,
} from "@/lib/sistema/moneda";

export type EstadoMoneda = {
  error: string;
  ok: string;
  valores: Record<string, string> | null;
  intento: string;
};

function leer(form: FormData) {
  return Object.fromEntries(
    [...form.entries()].filter(
      (par): par is [string, string] => typeof par[1] === "string",
    ),
  );
}

/** Registra o corrige (con motivo) el tipo de cambio de un día. Solo admin. */
export async function registrarTipoCambio(
  _prev: EstadoMoneda,
  form: FormData,
): Promise<EstadoMoneda> {
  const { client } = await requireAccess(true);
  const valores = leer(form);
  const fallo = (error: string) => ({ error, ok: "", valores, intento: "" });
  const d = formularioTipoCambio.safeParse(valores);
  if (!d.success) return fallo(primerError(d.error));
  const { error } = await client.rpc("registrar_tipo_cambio", {
    p_fecha: d.data.fecha,
    p_compra: d.data.compra,
    p_venta: d.data.venta,
    p_fuente: d.data.fuente,
    p_motivo: d.data.motivo,
  });
  if (error)
    return fallo(mensajeBase(error, "No se pudo guardar el tipo de cambio."));
  revalidatePath("/sistema/ventas/moneda");
  return {
    error: "",
    ok: "Tipo de cambio guardado.",
    valores: null,
    intento: "",
  };
}

/** Expresa una venta sin cobros ni comprobante en dólares, o de vuelta en soles. */
export async function definirMonedaVenta(
  _prev: EstadoMoneda,
  form: FormData,
): Promise<EstadoMoneda> {
  const { client, profile } = await requireAccess();
  if (!["admin", "vendedor"].includes(profile.rol)) notFound();
  const d = z
    .object({ venta: z.uuid(), moneda: z.enum(["PEN", "USD"]) })
    .safeParse(leer(form));
  if (!d.success)
    return {
      error: "Vuelve a abrir la venta.",
      ok: "",
      valores: null,
      intento: "",
    };
  const { error } = await client.rpc("definir_moneda_venta", {
    p_venta: d.data.venta,
    p_moneda: d.data.moneda,
  });
  if (error)
    return {
      error: mensajeBase(error, "No se pudo cambiar la moneda."),
      ok: "",
      valores: null,
      intento: "",
    };
  revalidatePath(`/sistema/ventas/${d.data.venta}`);
  return { error: "", ok: "Moneda actualizada.", valores: null, intento: "" };
}

/** Expresa una cotización en borrador en dólares (tipo de cambio de hoy) o de vuelta en soles. */
export async function definirMonedaCotizacion(
  _prev: EstadoMoneda,
  form: FormData,
): Promise<EstadoMoneda> {
  const { client, profile } = await requireAccess();
  if (!["admin", "vendedor"].includes(profile.rol)) notFound();
  const d = z
    .object({ cotizacion: z.uuid(), moneda: z.enum(["PEN", "USD"]) })
    .safeParse(leer(form));
  if (!d.success)
    return {
      error: "Vuelve a abrir la cotización.",
      ok: "",
      valores: null,
      intento: "",
    };
  const { error } = await client.rpc("definir_moneda_cotizacion", {
    p_id: d.data.cotizacion,
    p_moneda: d.data.moneda,
    p_fecha: null,
  });
  if (error)
    return {
      error: mensajeBase(error, "No se pudo cambiar la moneda."),
      ok: "",
      valores: null,
      intento: "",
    };
  revalidatePath(`/sistema/cotizaciones/${d.data.cotizacion}`);
  return { error: "", ok: "Moneda actualizada.", valores: null, intento: "" };
}

/** Cobro en soles o dólares con el tipo de cambio del día (admin y caja). */
export async function registrarCobroMoneda(
  _prev: EstadoMoneda,
  form: FormData,
): Promise<EstadoMoneda> {
  const { client, profile } = await requireAccess();
  if (!["admin", "caja"].includes(profile.rol)) notFound();
  const valores = leer(form);
  const fallo = (error: string) => ({
    error,
    ok: "",
    valores,
    intento: valores.id || randomUUID(),
  });
  const d = formularioCobroMoneda.safeParse(valores);
  if (!d.success) return fallo(primerError(d.error));
  const { error } = await client.rpc("registrar_cobro_moneda", {
    p_id: d.data.id,
    p_venta: d.data.venta,
    p_moneda: d.data.moneda,
    p_importe: d.data.importe,
    p_medio: d.data.medio,
    p_referencia: d.data.referencia,
  });
  if (error) return fallo(mensajeBase(error, "No se pudo registrar el cobro."));
  revalidatePath(`/sistema/ventas/${d.data.venta}`);
  return {
    error: "",
    ok: "Cobro registrado.",
    valores: null,
    intento: randomUUID(),
  };
}
