"use server";

import { revalidatePath, updateTag } from "next/cache";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { olvidarLogoConfigurado } from "@/lib/sistema/documentos-venta/logo";
import {
  camposEmpresa,
  formularioEmpresa,
  type ValoresEmpresa,
} from "@/lib/sistema/empresa-datos";

export type EstadoEmpresa = {
  error: string;
  ok: string;
  intento: number;
  valores: ValoresEmpresa | null;
};
export type EstadoRetiro = { error: string; ok: string };

function mensaje(error: { code?: string; message: string }, otro: string) {
  return error.code === "22023" || error.code === "42501"
    ? `${error.message}.`
    : otro;
}

export async function guardarEmpresa(
  prev: EstadoEmpresa,
  form: FormData,
): Promise<EstadoEmpresa> {
  const { client } = await requireAccess(true);
  const valores = Object.fromEntries(
    camposEmpresa.map((c) => [c, String(form.get(c) ?? "")]),
  ) as ValoresEmpresa;
  const intento = prev.intento + 1;
  const datos = formularioEmpresa.safeParse(valores);
  if (!datos.success)
    return {
      error: datos.error.issues[0]?.message || "Revisa los datos.",
      ok: "",
      intento,
      valores,
    };
  const { error } = await client.rpc("actualizar_empresa_erp", {
    p_datos: datos.data,
  });
  if (error)
    return {
      error: mensaje(error, "No se pudo guardar. Inténtalo de nuevo."),
      ok: "",
      intento,
      valores,
    };
  // getCompany() guarda la empresa en caché una hora: se renueva al guardar.
  updateTag("empresa");
  revalidatePath("/sistema/configuracion/empresa");
  return {
    error: "",
    ok: "Datos guardados. Los PDF nuevos ya usan estos datos.",
    intento,
    valores: null,
  };
}

export async function retirarLogo(
  _prev: EstadoRetiro,
  form: FormData,
): Promise<EstadoRetiro> {
  const { client } = await requireAccess(true);
  const motivo = z
    .string()
    .trim()
    .min(3)
    .max(300)
    .safeParse(form.get("motivo") ?? "");
  if (!motivo.success)
    return { error: "Escribe el motivo (3 a 300 caracteres).", ok: "" };
  const { error } = await client.rpc("retirar_logo_empresa_erp", {
    p_motivo: motivo.data,
  });
  if (error)
    return {
      error: mensaje(error, "No se pudo retirar el logo. Inténtalo de nuevo."),
      ok: "",
    };
  olvidarLogoConfigurado();
  revalidatePath("/sistema/configuracion/empresa");
  return { error: "", ok: "Logo retirado. Los PDF usan el logo de respaldo." };
}
