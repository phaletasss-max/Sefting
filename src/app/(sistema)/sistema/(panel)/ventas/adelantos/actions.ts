"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import {
  formularioAdelanto,
  formularioLiberacion,
  mensajeBase,
  primerError,
  rolesAdelanto,
} from "@/lib/sistema/adelantos";

export type EstadoAdelanto = {
  error: string;
  ok: string;
  valores: Record<string, string> | null;
  /** Identificador para el siguiente intento (idempotencia del cobro). */
  intento: string;
};

function leer(form: FormData) {
  return Object.fromEntries(
    [...form.entries()].filter(
      (par): par is [string, string] => typeof par[1] === "string",
    ),
  );
}

/** Registra un adelanto de una cotización aprobada u orden de trabajo (admin y caja). */
export async function registrarAdelanto(
  _prev: EstadoAdelanto,
  form: FormData,
): Promise<EstadoAdelanto> {
  const { client, profile } = await requireAccess();
  if (!rolesAdelanto.includes(profile.rol)) notFound();
  const valores = leer(form);
  const fallo = (error: string) => ({
    error,
    ok: "",
    valores,
    intento: valores.id || randomUUID(),
  });
  const datos = formularioAdelanto.safeParse(valores);
  if (!datos.success) return fallo(primerError(datos.error));
  const d = datos.data;
  const { error } = await client.rpc("registrar_adelanto", {
    p_id: d.id,
    p_origen: d.documento.origen,
    p_documento: d.documento.id,
    p_importe: d.importe,
    p_medio: d.medio,
    p_referencia: d.referencia,
  });
  if (error)
    return fallo(
      mensajeBase(error, "No se pudo registrar el adelanto. Intenta de nuevo."),
    );
  revalidatePath("/sistema/ventas/adelantos");
  revalidatePath("/sistema/caja");
  return {
    error: "",
    ok: "Adelanto registrado.",
    valores: null,
    intento: randomUUID(),
  };
}

export type EstadoSimple = {
  error: string;
  ok: string;
  valores: Record<string, string> | null;
};

/** Devuelve lo disponible del adelanto o lo deja como saldo a favor (solo admin). */
export async function liberarAdelanto(
  _prev: EstadoSimple,
  form: FormData,
): Promise<EstadoSimple> {
  const { client } = await requireAccess(true);
  const valores = leer(form);
  const datos = formularioLiberacion.safeParse(valores);
  if (!datos.success)
    return { error: primerError(datos.error), ok: "", valores };
  const d = datos.data;
  const { error } = await client.rpc("liberar_adelanto", {
    p_adelanto: d.adelanto,
    p_destino: d.destino,
    p_motivo: d.motivo,
    p_referencia: d.referencia,
  });
  if (error)
    return {
      error: mensajeBase(error, "No se pudo liberar el adelanto."),
      ok: "",
      valores,
    };
  revalidatePath("/sistema/ventas/adelantos");
  return {
    error: "",
    ok:
      d.destino === "devolucion"
        ? "Devolución registrada."
        : "El adelanto quedó como saldo a favor del cliente.",
    valores: null,
  };
}

/** Aplica un adelanto o saldo a favor del cliente a una venta con saldo (admin y caja). */
export async function aplicarAdelanto(
  _prev: EstadoSimple,
  form: FormData,
): Promise<EstadoSimple> {
  const { client, profile } = await requireAccess();
  if (!rolesAdelanto.includes(profile.rol)) notFound();
  const datos = z
    .object({ adelanto: z.uuid(), venta: z.uuid() })
    .safeParse(leer(form));
  if (!datos.success)
    return { error: "Vuelve a abrir la venta.", ok: "", valores: null };
  const { error } = await client.rpc("aplicar_adelanto", {
    p_adelanto: datos.data.adelanto,
    p_venta: datos.data.venta,
  });
  if (error)
    return {
      error: mensajeBase(error, "No se pudo aplicar el adelanto."),
      ok: "",
      valores: null,
    };
  revalidatePath(`/sistema/ventas/${datos.data.venta}`);
  revalidatePath("/sistema/ventas/adelantos");
  return { error: "", ok: "Adelanto aplicado a la venta.", valores: null };
}
