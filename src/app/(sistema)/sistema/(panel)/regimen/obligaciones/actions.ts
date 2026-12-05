"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { codigosRegimen, mensajeBase } from "@/lib/sistema/regimen";

export type EstadoObligacion = {
  error: string;
  ok: string;
  valores?: Record<string, string>;
};

const ruta = "/sistema/regimen/obligaciones";
const texto = z.string().trim();
const monto = texto.regex(/^\d{1,10}(\.\d{1,2})?$/);
const valores = (form: FormData) =>
  Object.fromEntries(
    [...form.entries()].map(([k, v]) => [k, typeof v === "string" ? v : ""]),
  );

export async function guardarObligacion(
  _prev: EstadoObligacion,
  form: FormData,
): Promise<EstadoObligacion> {
  const { client } = await requireAccess(true);
  const escritos = valores(form);
  const datos = z
    .object({
      id: z.union([z.uuid(), z.literal("")]),
      regimen: z.enum(codigosRegimen),
      desde: z.union([monto, z.literal("")]),
      hasta: z.union([monto, z.literal("")]),
      unidad: z.enum(["soles", "uit"]),
      obligacion: texto.min(3).max(200),
      enlace: texto.max(160),
      fuente: texto.min(3).max(300),
    })
    .safeParse(escritos);
  if (!datos.success)
    return {
      error:
        "Revisa la obligación (3 a 200 caracteres), el rango de ingresos (montos con hasta dos decimales) y la fuente.",
      ok: "",
      valores: escritos,
    };
  const d = datos.data;
  const { error } = await client.rpc("guardar_obligacion_regimen", {
    p_id: d.id || null,
    p_regimen: d.regimen,
    p_desde: d.desde || "0",
    p_hasta: d.hasta || null,
    p_unidad: d.unidad,
    p_obligacion: d.obligacion,
    p_enlace: d.enlace || null,
    p_fuente: d.fuente,
  });
  if (error)
    return {
      error: mensajeBase(error, "No se pudo guardar la obligación."),
      ok: "",
      valores: escritos,
    };
  revalidatePath(ruta);
  return {
    error: "",
    ok: "Obligación guardada. Queda pendiente hasta que el contador la confirme.",
  };
}

export async function confirmarObligacion(
  _prev: EstadoObligacion,
  form: FormData,
): Promise<EstadoObligacion> {
  const { client } = await requireAccess(true);
  const escritos = valores(form);
  const datos = z
    .object({ id: z.uuid(), contador: texto.min(3).max(120) })
    .safeParse(escritos);
  if (!datos.success)
    return {
      error: "Escribe el nombre del contador que la confirmó.",
      ok: "",
      valores: escritos,
    };
  const { error } = await client.rpc("confirmar_obligacion_regimen", {
    p_id: datos.data.id,
    p_contador: datos.data.contador,
  });
  if (error)
    return {
      error: mensajeBase(error, "No se pudo confirmar la obligación."),
      ok: "",
      valores: escritos,
    };
  revalidatePath(ruta);
  return { error: "", ok: "Obligación confirmada." };
}

export async function retirarObligacion(
  _prev: EstadoObligacion,
  form: FormData,
): Promise<EstadoObligacion> {
  const { client } = await requireAccess(true);
  const escritos = valores(form);
  const datos = z
    .object({ id: z.uuid(), motivo: texto.min(3).max(240) })
    .safeParse(escritos);
  if (!datos.success)
    return {
      error: "Escribe el motivo (3 a 240 caracteres).",
      ok: "",
      valores: escritos,
    };
  const { error } = await client.rpc("retirar_obligacion_regimen", {
    p_id: datos.data.id,
    p_motivo: datos.data.motivo,
  });
  if (error)
    return {
      error: mensajeBase(error, "No se pudo retirar la obligación."),
      ok: "",
      valores: escritos,
    };
  revalidatePath(ruta);
  return { error: "", ok: "Obligación retirada." };
}
