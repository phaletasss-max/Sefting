"use server";

import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { rolesRegistrarCobro, rolesRegistrarVenta } from "@/lib/sistema/ventas";

const decimal = (pattern: RegExp) =>
  z
    .string()
    .trim()
    .transform((value) => value.replace(",", "."))
    .pipe(z.string().regex(pattern));
const precio = decimal(/^\d{1,10}(\.\d{1,2})?$/);
const cantidad = decimal(/^\d{1,5}(\.\d{1,3})?$/).refine(
  (valor) => Number(valor) > 0,
);
const lineas = z
  .array(
    z.object({
      tipo: z.enum(["servicio", "repuesto"]),
      descripcion: z.string().trim().min(2).max(1000),
      cantidad,
      precio,
    }),
  )
  .min(1)
  .max(20);

export async function registrarVenta(
  _previous: { error: string },
  form: FormData,
) {
  const { client, profile } = await requireAccess();
  if (!rolesRegistrarVenta.includes(profile.rol)) notFound();
  const visita = z.uuid().safeParse(form.get("visita"));
  const tipos = form.getAll("tipo");
  const descripciones = form.getAll("descripcion");
  const cantidades = form.getAll("cantidad");
  const precios = form.getAll("precio");
  const detalle = lineas.safeParse(
    tipos.map((tipo, i) => ({
      tipo,
      descripcion: descripciones[i],
      cantidad: cantidades[i],
      precio: precios[i],
    })),
  );
  if (!visita.success || !detalle.success)
    return { error: "Revisa las líneas de la venta y sus importes." };
  const { data, error } = await client.rpc("crear_venta_taller", {
    p_visita: visita.data,
    p_items: detalle.data,
  });
  if (error || !data) {
    return {
      error:
        error?.code === "22023"
          ? "Verifica que la cotización esté aprobada y que las líneas sumen su subtotal."
          : "No se pudo registrar la venta. Intenta nuevamente.",
    };
  }
  redirect(`/sistema/ventas/${data}`);
}

const cobro = z.object({
  id: z.uuid(),
  venta: z.uuid(),
  importe: precio.refine((valor) => Number(valor) > 0),
  medio: z.enum(["efectivo", "tarjeta", "transferencia", "billetera"]),
  referencia: z.string().trim().max(100),
});

export async function registrarCobro(
  _previous: { error: string },
  form: FormData,
) {
  const { client, profile } = await requireAccess();
  if (!rolesRegistrarCobro.includes(profile.rol)) notFound();
  const parsed = cobro.safeParse(Object.fromEntries(form));
  if (!parsed.success)
    return { error: "Revisa el importe y el medio de cobro." };
  const { id, venta, importe, medio, referencia } = parsed.data;
  const { error } = await client.rpc("registrar_cobro_taller", {
    p_id: id,
    p_venta: venta,
    p_importe: importe,
    p_medio: medio,
    p_referencia: referencia,
  });
  if (error?.code === "22023")
    return {
      error:
        "El importe supera el saldo disponible o el cobro ya fue registrado con otros datos. Actualiza la venta para revisar el saldo.",
    };
  if (error)
    return {
      error:
        "No se pudo confirmar el cobro. Puedes reintentar desde este formulario.",
    };
  redirect(`/sistema/ventas/${venta}?cobro=${id}#cobros`);
}
