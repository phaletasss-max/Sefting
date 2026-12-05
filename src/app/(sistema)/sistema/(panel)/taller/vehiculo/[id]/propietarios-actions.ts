"use server";

import { revalidatePath } from "next/cache";
import type { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import {
  cambioPropietario,
  cierreVinculo,
  vinculoVehiculo,
} from "@/lib/sistema/propietarios";

export type EstadoVinculo = {
  error: string;
  ok: string;
  valores: Record<string, string> | null;
};

function leer(form: FormData) {
  return Object.fromEntries(
    [...form.entries()].filter(
      (par): par is [string, string] => typeof par[1] === "string",
    ),
  );
}

async function ejecutar<T extends z.ZodType>(
  form: FormData,
  esquema: T,
  rpc: string,
  argumentos: (datos: z.output<T>) => Record<string, unknown>,
  ok: string,
): Promise<EstadoVinculo> {
  const { client } = await requireAccess();
  const valores = leer(form);
  const datos = esquema.safeParse(valores);
  if (!datos.success)
    return {
      error: datos.error.issues[0]?.message ?? "Revisa los datos.",
      ok: "",
      valores,
    };
  const { error } = await client.rpc(rpc, argumentos(datos.data));
  if (error)
    return {
      error:
        error.code === "22023" || error.code === "42501"
          ? `${error.message}.`
          : "No se pudo guardar el cambio.",
      ok: "",
      valores,
    };
  revalidatePath(`/sistema/taller/vehiculo/${valores.vehiculo}`);
  return { error: "", ok, valores: null };
}

/** Reemplaza al propietario principal y conserva el historial (PT-27.4). */
export async function cambiarPropietario(
  _prev: EstadoVinculo,
  form: FormData,
): Promise<EstadoVinculo> {
  return ejecutar(
    form,
    cambioPropietario,
    "cambiar_propietario_vehiculo",
    (d) => ({
      p_vehiculo: d.vehiculo,
      p_cliente: d.cliente,
      p_desde: d.desde,
      p_motivo: d.motivo,
    }),
    "Propietario actualizado.",
  );
}

/** Vincula a un conductor o encargado sin reemplazar al principal. */
export async function vincularCliente(
  _prev: EstadoVinculo,
  form: FormData,
): Promise<EstadoVinculo> {
  return ejecutar(
    form,
    vinculoVehiculo,
    "vincular_cliente_vehiculo",
    (d) => ({
      p_vehiculo: d.vehiculo,
      p_cliente: d.cliente,
      p_relacion: d.relacion,
      p_desde: d.desde,
    }),
    "Vínculo agregado.",
  );
}

/** Cierra el vínculo de un conductor o encargado con su motivo. */
export async function desvincularCliente(
  _prev: EstadoVinculo,
  form: FormData,
): Promise<EstadoVinculo> {
  return ejecutar(
    form,
    cierreVinculo,
    "desvincular_cliente_vehiculo",
    (d) => ({ p_id: d.id, p_motivo: d.motivo }),
    "Vínculo cerrado.",
  );
}
