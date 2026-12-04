"use server";

import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { rolesRegistrarCobro } from "@/lib/sistema/ventas";

const referencia = z
  .string()
  .trim()
  .max(100)
  .transform((valor) => valor || null);
const campos = z.object({
  venta: z.uuid(),
  motivo: z.string().trim().min(3).max(240),
  confirmado: z.literal("si"),
});
const erroresRevisables = new Set([
  "Revisa los cobros y sus referencias de devolución",
  "Abre un turno de caja para devolver efectivo",
  "El retiro excede el efectivo esperado",
  "La venta ya tiene una devolución registrada",
  "La venta está anulada",
]);

export async function registrarDevolucion(
  _estado: { error: string },
  form: FormData,
) {
  const { client, profile } = await requireAccess();
  if (!rolesRegistrarCobro.includes(profile.rol)) notFound();
  const datos = campos.safeParse(Object.fromEntries(form));
  if (!datos.success)
    return { error: "Revisa el motivo y confirma la devolución." };
  const referencias: Record<string, string | null> = {};
  for (const [nombre, valor] of form.entries()) {
    if (!nombre.startsWith("cobro_")) continue;
    const id = z.uuid().safeParse(nombre.slice(6));
    const dato = referencia.safeParse(valor);
    if (!id.success || !dato.success || Object.hasOwn(referencias, id.data)) {
      return { error: "Revisa las referencias de devolución." };
    }
    referencias[id.data] = dato.data;
  }
  const { venta, motivo } = datos.data;
  const { error } = await client.rpc("devolver_venta_mostrador", {
    p_venta: venta,
    p_motivo: motivo,
    p_referencias: referencias,
  });
  if (error) {
    if (error.code === "22023" && erroresRevisables.has(error.message)) {
      return { error: `${error.message}.` };
    }
    return {
      error:
        "No se pudo confirmar la devolución. Revisa si ya quedó registrada antes de reintentar.",
    };
  }
  redirect(`/sistema/ventas/${venta}/devolucion`);
}
