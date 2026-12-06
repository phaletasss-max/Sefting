"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { accesoAccion } from "@/lib/sistema/acceso-accion";
import { registrarDenegado } from "@/lib/sistema/permisos";

const datosAjuste = z.object({
  id: z.uuid(),
  producto: z.string().trim().min(1).max(120),
  almacen: z.string().min(1).max(120),
  variacion: z
    .string()
    .trim()
    .transform((valor) => valor.replace(",", "."))
    .pipe(z.string().regex(/^-?\d{1,10}(\.\d{1,4})?$/))
    .refine((valor) => Number(valor) !== 0),
});

export async function registrarAjuste(
  _anterior: { error: string },
  formulario: FormData,
) {
  const { client } = await accesoAccion("stock.ajustar");
  const datos = datosAjuste.safeParse(Object.fromEntries(formulario));
  if (!datos.success)
    return { error: "Revisa el repuesto, el almacén y la variación." };

  const ajuste = datos.data;
  const { error } = await client.rpc("ajustar_stock_erp", {
    p_id: ajuste.id,
    p_producto: ajuste.producto,
    p_almacen: ajuste.almacen,
    p_delta: ajuste.variacion,
  });
  if (error) await registrarDenegado(client, error);
  if (error)
    return {
      error:
        error.code === "22023"
          ? error.message.startsWith("Stock insuficiente")
            ? `${error.message}. Actualiza el saldo antes de volver a intentar.`
            : "El ajuste no se pudo aplicar. Verifica la disponibilidad y actualiza el saldo antes de volver a intentar."
          : "No se pudo confirmar el ajuste. Puedes reintentar desde este formulario.",
    };

  const filtro = new URLSearchParams({
    q: ajuste.producto,
    almacen: ajuste.almacen,
    ajuste: ajuste.id,
  });
  redirect(`/sistema/inventario/kardex?${filtro}#movimientos`);
}
