"use server";

import { revalidatePath } from "next/cache";
import { redirect, notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";

const importe = z
  .string()
  .trim()
  .regex(/^\d{1,8}([.,]\d{1,2})?$/)
  .transform((value) => Number(value.replace(",", ".")));
const datos = z.object({
  id: z.uuid(),
  visita: z.uuid(),
  tipo: z.enum(["constancia", "boleta", "factura"]),
  receptor: z.string().trim().min(2).max(120),
  documento: z.string().trim().max(32),
  detalle: z.string().trim().min(3).max(1000),
  subtotal: importe,
  impuesto: importe,
});

export async function registrarDocumento(
  _previous: { error: string },
  form: FormData,
) {
  const { client, profile } = await requireAccess();
  if (!["admin", "caja"].includes(profile.rol)) notFound();

  const parsed = datos.safeParse(Object.fromEntries(form));
  if (!parsed.success)
    return { error: "Revisa el receptor, el detalle y los importes." };

  const d = parsed.data;
  if (d.tipo === "factura" && !/^\d{11}$/.test(d.documento)) {
    return {
      error: "Para el borrador de factura, escribe un RUC de 11 dígitos.",
    };
  }

  const { error } = await client.rpc("registrar_documento_servicio", {
    p_id: d.id,
    p_visita: d.visita,
    p_tipo: d.tipo,
    p_receptor: d.receptor,
    p_documento: d.documento,
    p_detalle: d.detalle,
    p_subtotal: d.subtotal,
    p_impuesto: d.impuesto,
  });
  if (error)
    return {
      error:
        error.code === "22023"
          ? `${error.message}.`
          : "No se pudo guardar el documento. Intenta nuevamente.",
    };

  revalidatePath("/sistema/facturacion");
  redirect("/sistema/facturacion?visita=" + d.visita + "#doc-" + d.id);
}
