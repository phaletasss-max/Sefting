"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { fichaVehiculo } from "@/lib/sistema/vehiculo-ficha";

export type EstadoFicha = {
  error: string;
  ok: string;
  valores: Record<string, string> | null;
};

/** Corrige los datos técnicos y descriptivos del vehículo desde su ficha (PT-27.3). */
export async function actualizarFicha(
  _prev: EstadoFicha,
  form: FormData,
): Promise<EstadoFicha> {
  const { client } = await requireAccess();
  const valores = Object.fromEntries(
    [...form.entries()].filter(
      (par): par is [string, string] => typeof par[1] === "string",
    ),
  );
  const fallo = (error: string) => ({ error, ok: "", valores });
  const id = z.uuid().safeParse(valores.id);
  if (!id.success) return fallo("Vuelve a abrir el vehículo.");
  const datos = fichaVehiculo.safeParse(valores);
  if (!datos.success)
    return fallo(
      "Revisa la ficha: año entre 1900 y 2100, versión y motor hasta 60 caracteres.",
    );
  const { error } = await client.rpc("actualizar_ficha_vehiculo", {
    p_id: id.data,
    p: datos.data,
  });
  if (error)
    return fallo(
      error.code === "22023" || error.code === "42501"
        ? `${error.message}.`
        : "No se pudo guardar la ficha.",
    );
  revalidatePath(`/sistema/taller/vehiculo/${id.data}`);
  return { error: "", ok: "Ficha actualizada.", valores: null };
}
