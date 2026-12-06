"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  articulo,
  parametrosArticulo,
} from "@/lib/sistema/catalogo-formulario";
import { accesoAccion } from "@/lib/sistema/acceso-accion";
import { registrarDenegado } from "@/lib/sistema/permisos";

export type EstadoArticulo = { error: string; ok: string };

export async function guardarArticulo(
  _prev: EstadoArticulo,
  form: FormData,
): Promise<EstadoArticulo> {
  const { client } = await accesoAccion("producto.gestionar");
  const datos = articulo.safeParse(Object.fromEntries(form));
  if (!datos.success)
    return {
      error:
        "Revisa los datos: nombre de 2 a 120 caracteres, importes con hasta 2 decimales, códigos sin espacios y stock mínimo no mayor que el máximo.",
      ok: "",
    };
  const d = datos.data;
  const { error } = await client.rpc(
    "guardar_producto_erp",
    parametrosArticulo(d),
  );
  if (error) await registrarDenegado(client, error);
  if (error)
    return {
      error:
        error.code === "23505"
          ? error.message.startsWith("El SKU")
            ? error.message
            : "El SKU o código de barras ya está en uso."
          : error.code === "42501"
            ? "No tienes permiso para modificar el catálogo."
            : error.code === "22023"
              ? error.message
              : "No se pudo guardar. Inténtalo de nuevo.",
      ok: "",
    };
  const ruta =
    d.tipo === "servicio" ? "/sistema/servicios" : "/sistema/productos";
  revalidatePath(ruta);
  if (d.nuevo === "si")
    redirect(`${ruta}?q=${encodeURIComponent(d.nombre)}&creado=1`);
  return { error: "", ok: "Cambios guardados." };
}
