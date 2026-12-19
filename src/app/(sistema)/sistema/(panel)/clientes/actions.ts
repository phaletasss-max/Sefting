"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { esRuc } from "@/lib/sistema/documentos-venta/modelo";
import { mensajeBase } from "@/lib/sistema/regimen";

export type EstadoCliente = { error: string; ok: string };
const texto = z.string().trim();

export async function actualizarCliente(
  _prev: EstadoCliente,
  form: FormData,
): Promise<EstadoCliente> {
  const { client } = await requireAccess();
  const datos = z
    .object({
      id: z.uuid(),
      nombre: texto.min(2).max(120),
      documento: texto.max(25),
      telefono: texto.max(25),
      activo: z.enum(["si", "no"]),
    })
    .safeParse(Object.fromEntries(form));
  if (!datos.success)
    return { error: "Revisa el nombre, el DNI/RUC y el teléfono.", ok: "" };
  const d = datos.data;
  const { error } = await client.rpc("actualizar_cliente", {
    p_id: d.id,
    p_nombre: d.nombre,
    p_documento: d.documento,
    p_telefono: d.telefono,
    p_activo: d.activo === "si",
  });
  if (error)
    return {
      error:
        error.code === "22023" || error.code === "42501"
          ? `${error.message}.`
          : "No se pudo guardar el cliente.",
      ok: "",
    };
  revalidatePath("/sistema/clientes");
  revalidatePath(`/sistema/clientes/${d.id}`);
  return { error: "", ok: "Cliente actualizado." };
}

export type EstadoNuevoCliente = {
  error: string;
  valores: Record<string, string>;
};

/** Registra un cliente sin vehículo y abre su ficha. */
export async function crearCliente(
  _prev: EstadoNuevoCliente,
  form: FormData,
): Promise<EstadoNuevoCliente> {
  const { client } = await requireAccess();
  const valores: Record<string, string> = {};
  for (const [k, v] of form) if (typeof v === "string") valores[k] = v;
  const datos = z
    .object({
      nombre: texto.min(2).max(120),
      documento: texto.max(25),
      telefono: texto.max(25),
      whatsapp: texto.max(25),
      correo: texto.max(254),
      direccion: texto.max(200),
    })
    .safeParse(valores);
  if (!datos.success)
    return { error: "Revisa el nombre y el largo de los datos.", valores };
  const d = datos.data;
  const digitos = d.documento.replace(/[\s.-]/g, "");
  if (/^\d{11}$/.test(digitos) && !esRuc(digitos))
    return {
      error: "Ese RUC no existe: revisa los dígitos, el último no corresponde.",
      valores,
    };
  const { data, error } = await client.rpc("crear_cliente_erp", {
    p_nombre: d.nombre,
    p_documento: d.documento,
    p_telefono: d.telefono,
    p_whatsapp: d.whatsapp,
    p_correo: d.correo,
    p_direccion: d.direccion,
  });
  if (error)
    return {
      error: mensajeBase(error, "No se pudo guardar el cliente."),
      valores,
    };
  revalidatePath("/sistema/clientes");
  redirect(`/sistema/clientes/${data}`);
}
