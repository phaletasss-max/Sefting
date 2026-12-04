"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";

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
