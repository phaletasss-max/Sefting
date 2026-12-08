"use server";

import { redirect } from "next/navigation";
import { accesoAccion } from "@/lib/sistema/acceso-accion";
import { datosAjusteStock, errorAjusteStock } from "@/lib/sistema/kardex";
import { registrarDenegado } from "@/lib/sistema/permisos";

export async function registrarAjuste(
  _anterior: { error: string },
  formulario: FormData,
) {
  const { client } = await accesoAccion("stock.ajustar");
  const datos = datosAjusteStock.safeParse(Object.fromEntries(formulario));
  if (!datos.success) return { error: errorAjusteStock(datos.error) };

  const ajuste = datos.data;
  const { error } = await client.rpc("ajustar_stock_erp", {
    p_id: ajuste.id,
    p_producto: ajuste.producto,
    p_almacen: ajuste.almacen,
    p_delta: ajuste.variacion,
    p_motivo: ajuste.motivo,
  });
  if (error) await registrarDenegado(client, error);
  if (error)
    return {
      error:
        error.code === "22023"
          ? error.message.startsWith("Stock insuficiente")
            ? `${error.message}. Actualiza el saldo antes de volver a intentar.`
            : error.message.startsWith("Escribe el motivo")
              ? `${error.message}.`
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
