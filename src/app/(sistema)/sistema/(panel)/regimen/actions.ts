"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import {
  clavesParametro,
  codigosRegimen,
  mensajeBase,
  type ClaveParametro,
} from "@/lib/sistema/regimen";

export type EstadoFormulario = {
  error: string;
  ok: string;
  valores?: Record<string, string>;
};

const texto = z.string().trim();
const valores = (form: FormData) =>
  Object.fromEntries(
    [...form.entries()].map(([k, v]) => [k, typeof v === "string" ? v : ""]),
  );

export async function cambiarRegimen(
  _prev: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
  const { client } = await requireAccess(true);
  const escritos = valores(form);
  const datos = z
    .object({
      regimen: z.enum(codigosRegimen),
      desde: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
      motivo: texto.min(3).max(240),
      confirmado: z.literal("si"),
    })
    .safeParse(escritos);
  if (!datos.success)
    return {
      error:
        "Elige el régimen y el mes de inicio, escribe el motivo (3 a 240 caracteres) y marca la confirmación.",
      ok: "",
      valores: escritos,
    };
  const { error } = await client.rpc("cambiar_regimen_tributario", {
    p_regimen: datos.data.regimen,
    p_desde: `${datos.data.desde}-01`,
    p_motivo: datos.data.motivo,
    p_confirmado: true,
  });
  if (error)
    return {
      error: mensajeBase(error, "No se pudo registrar el cambio de régimen."),
      ok: "",
      valores: escritos,
    };
  revalidatePath("/sistema/regimen");
  revalidatePath("/sistema");
  return { error: "", ok: "Cambio de régimen registrado." };
}

export async function anularRegimen(
  _prev: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
  const { client } = await requireAccess(true);
  const escritos = valores(form);
  const datos = z
    .object({ id: z.uuid(), motivo: texto.min(3).max(240) })
    .safeParse(escritos);
  if (!datos.success)
    return {
      error: "Escribe el motivo de la anulación (3 a 240 caracteres).",
      ok: "",
      valores: escritos,
    };
  const { error } = await client.rpc("anular_regimen_historial", {
    p_id: datos.data.id,
    p_motivo: datos.data.motivo,
  });
  if (error)
    return {
      error: mensajeBase(error, "No se pudo anular el registro."),
      ok: "",
      valores: escritos,
    };
  revalidatePath("/sistema/regimen");
  revalidatePath("/sistema");
  return { error: "", ok: "Registro anulado." };
}

export async function guardarParametro(
  _prev: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
  const { client } = await requireAccess(true);
  const escritos = valores(form);
  const datos = z
    .object({
      anio: z.coerce.number().int().min(2000).max(2100),
      clave: z.enum(
        Object.keys(clavesParametro) as [ClaveParametro, ...ClaveParametro[]],
      ),
      regimen: z.union([z.enum(codigosRegimen), z.literal("")]),
      valor: texto.regex(/^\d{1,10}(\.\d{1,2})?$/),
      unidad: z.enum(["soles", "uit"]),
      fuente: texto.min(3).max(300),
      fecha_fuente: z.iso.date(),
    })
    .safeParse(escritos);
  if (!datos.success)
    return {
      error:
        "Revisa el parámetro: valor positivo con hasta dos decimales, fuente (3 a 300 caracteres) y fecha de la fuente.",
      ok: "",
      valores: escritos,
    };
  const d = datos.data;
  const { error } = await client.rpc("guardar_parametro_tributario", {
    p_anio: d.anio,
    p_regimen: d.clave === "uit" ? null : d.regimen || null,
    p_clave: d.clave,
    p_valor: d.valor,
    p_unidad: d.clave === "uit" ? "soles" : d.unidad,
    p_fuente: d.fuente,
    p_fecha_fuente: d.fecha_fuente,
  });
  if (error)
    return {
      error: mensajeBase(error, "No se pudo guardar el parámetro."),
      ok: "",
      valores: escritos,
    };
  revalidatePath("/sistema/regimen");
  return {
    error: "",
    ok: "Parámetro guardado. Queda pendiente hasta que el contador lo confirme.",
  };
}

export async function confirmarParametro(
  _prev: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
  const { client } = await requireAccess(true);
  const escritos = valores(form);
  const datos = z
    .object({ id: z.uuid(), contador: texto.min(3).max(120) })
    .safeParse(escritos);
  if (!datos.success)
    return {
      error: "Escribe el nombre del contador que confirmó el valor.",
      ok: "",
      valores: escritos,
    };
  const { error } = await client.rpc("confirmar_parametro_tributario", {
    p_id: datos.data.id,
    p_contador: datos.data.contador,
  });
  if (error)
    return {
      error: mensajeBase(error, "No se pudo confirmar el parámetro."),
      ok: "",
      valores: escritos,
    };
  revalidatePath("/sistema/regimen");
  revalidatePath("/sistema");
  return { error: "", ok: "Parámetro confirmado." };
}

export async function retirarParametro(
  _prev: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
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
  const { error } = await client.rpc("retirar_parametro_tributario", {
    p_id: datos.data.id,
    p_motivo: datos.data.motivo,
  });
  if (error)
    return {
      error: mensajeBase(error, "No se pudo retirar el parámetro."),
      ok: "",
      valores: escritos,
    };
  revalidatePath("/sistema/regimen");
  revalidatePath("/sistema");
  return { error: "", ok: "Parámetro retirado." };
}
