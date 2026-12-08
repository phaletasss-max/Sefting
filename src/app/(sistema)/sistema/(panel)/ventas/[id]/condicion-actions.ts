"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";

export type EstadoCondicion = { error: string; ok: string };

const datos = z.discriminatedUnion("forma", [
  z.object({ venta: z.uuid(), forma: z.literal("contado") }),
  z.object({
    venta: z.uuid(),
    forma: z.literal("credito"),
    vence: z.iso.date(),
  }),
]);

/** PT-09.4: solo administración fija contado o crédito, antes de reservar el comprobante. */
export async function definirCondicionPago(
  _prev: EstadoCondicion,
  form: FormData,
): Promise<EstadoCondicion> {
  const { client } = await requireAccess(true);
  const d = datos.safeParse(Object.fromEntries(form));
  if (!d.success)
    return { error: "Elige contado, o crédito con su fecha de pago.", ok: "" };
  const { error } = await client.rpc("definir_condicion_pago_venta", {
    p_venta: d.data.venta,
    p_forma: d.data.forma,
    p_vence: d.data.forma === "credito" ? d.data.vence : null,
  });
  if (error)
    return {
      error:
        error.code === "22023"
          ? error.message
          : "No se pudo guardar la condición de pago.",
      ok: "",
    };
  revalidatePath(`/sistema/ventas/${d.data.venta}`);
  return {
    error: "",
    ok:
      d.data.forma === "credito"
        ? "Venta al crédito guardada. Emítela con factura."
        : "Venta al contado guardada.",
  };
}
