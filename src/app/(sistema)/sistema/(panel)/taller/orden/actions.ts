"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";

/** Resultado de un formulario de la orden de trabajo: conserva lo escrito si falla. */
export type EstadoOrden = {
  error: string;
  ok: string;
  valores: Record<string, string> | null;
  intento: number;
};

const texto = z.string().trim();

function valores(form: FormData) {
  return Object.fromEntries(
    [...form.entries()].filter(
      (par): par is [string, string] => typeof par[1] === "string",
    ),
  );
}

/** Mensaje de la base si es de validación o permiso; si no, el genérico. */
function mensaje(error: { code?: string; message: string }, otro: string) {
  return error.code === "22023" || error.code === "42501"
    ? `${error.message}.`
    : otro;
}

function resultado(
  previo: EstadoOrden,
  datos: Record<string, string>,
  error: string,
  ok = "",
): EstadoOrden {
  return {
    error,
    ok,
    valores: error ? datos : null,
    intento: previo.intento + 1,
  };
}

function refrescar(visita: string) {
  revalidatePath(`/sistema/taller/visita/${visita}`);
  revalidatePath("/sistema/taller");
}

/** Corrige el motivo de ingreso y los problemas que reporta el cliente. */
export async function actualizarIngresoOrden(
  previo: EstadoOrden,
  form: FormData,
): Promise<EstadoOrden> {
  const { client } = await requireAccess();
  const datos = valores(form);
  const parsed = z
    .object({
      visita: z.uuid(),
      orden: z.uuid(),
      motivo_ingreso: texto.min(3).max(500),
      problemas_reportados: texto.max(2000).default(""),
    })
    .safeParse(datos);
  if (!parsed.success)
    return resultado(
      previo,
      datos,
      "Escribe el motivo de ingreso (3 a 500 caracteres) y hasta 2000 caracteres de problemas.",
    );
  const { error } = await client.rpc("actualizar_ingreso_ot", {
    p_orden: parsed.data.orden,
    p_motivo: parsed.data.motivo_ingreso,
    p_problemas: parsed.data.problemas_reportados,
  });
  if (error)
    return resultado(
      previo,
      datos,
      mensaje(error, "No se pudo guardar el motivo de ingreso."),
    );
  refrescar(parsed.data.visita);
  return resultado(previo, datos, "", "Motivo de ingreso guardado.");
}
