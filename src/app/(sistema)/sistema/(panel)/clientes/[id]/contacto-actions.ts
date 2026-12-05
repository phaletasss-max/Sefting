"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { contactoCliente } from "@/lib/sistema/clientes-contacto";

export type EstadoContacto = {
  error: string;
  ok: string;
  valores: Record<string, string> | null;
};

/** Guarda WhatsApp, correo, dirección, notas internas y etiquetas del cliente (PT-27.1). */
export async function actualizarContacto(
  _prev: EstadoContacto,
  form: FormData,
): Promise<EstadoContacto> {
  const { client, profile } = await requireAccess();
  const valores = Object.fromEntries(
    [...form.entries()].filter(
      (par): par is [string, string] => typeof par[1] === "string",
    ),
  );
  const fallo = (error: string) => ({ error, ok: "", valores });
  if (profile.rol !== "admin" && profile.rol !== "vendedor")
    return fallo("No tienes permiso para editar clientes.");
  const id = z.uuid().safeParse(valores.id);
  if (!id.success) return fallo("Vuelve a abrir el cliente.");
  const datos = contactoCliente(valores);
  if (!datos.ok) return fallo(datos.error);
  const d = datos.datos;
  const { error } = await client.rpc("actualizar_contacto_cliente", {
    p_id: id.data,
    p_whatsapp: d.whatsapp,
    p_correo: d.correo,
    p_direccion: d.direccion,
    p_notas: d.notas,
    p_etiquetas: d.etiquetas,
  });
  if (error)
    return fallo(
      error.code === "22023" || error.code === "42501"
        ? `${error.message}.`
        : "No se pudo guardar el contacto.",
    );
  revalidatePath("/sistema/clientes");
  revalidatePath(`/sistema/clientes/${id.data}`);
  return { error: "", ok: "Contacto actualizado.", valores: null };
}
