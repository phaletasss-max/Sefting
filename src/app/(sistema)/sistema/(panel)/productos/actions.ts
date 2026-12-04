"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";

const texto = z.string().trim();
const importe = texto
  .regex(/^(?:\d{1,8}(?:\.\d{1,2})?)?$/)
  .transform((valor) => (valor ? Number(valor) : null));

const articulo = z.object({
  id: texto.min(1).max(250),
  nuevo: z.enum(["si", "no"]),
  tipo: z.enum(["almacenable", "servicio"]),
  nombre: texto.min(2).max(120),
  categoria: texto.max(60),
  marca: texto.max(60),
  descripcion: texto.max(500),
  unidad: texto.max(12),
  sku: texto.regex(/^[A-Za-z0-9._-]{0,40}$/),
  codigo_barras: texto.regex(/^[0-9A-Za-z-]{0,40}$/),
  costo: importe,
  precio: importe,
  activo: z.enum(["si", "no"]),
});

export type EstadoArticulo = { error: string; ok: string };

export async function guardarArticulo(
  _prev: EstadoArticulo,
  form: FormData,
): Promise<EstadoArticulo> {
  const { client } = await requireAccess(true);
  const datos = articulo.safeParse(Object.fromEntries(form));
  if (!datos.success)
    return {
      error:
        "Revisa los datos: nombre de 2 a 120 caracteres, importes con hasta 2 decimales y códigos sin espacios.",
      ok: "",
    };
  const d = datos.data;
  const { error } = await client.rpc("guardar_producto_erp", {
    p_id: d.id,
    p_tipo: d.tipo,
    p_nombre: d.nombre,
    p_categoria: d.categoria,
    p_marca: d.marca,
    p_descripcion: d.descripcion,
    p_unidad: d.unidad,
    p_sku: d.sku,
    p_codigo_barras: d.codigo_barras,
    p_costo: d.costo,
    p_precio: d.precio,
    p_activo: d.activo === "si",
  });
  if (error)
    return {
      error:
        error.code === "23505"
          ? error.message.startsWith("El SKU")
            ? error.message
            : "El SKU o código de barras ya está en uso."
          : error.code === "42501"
            ? "No tienes permiso para modificar el catálogo."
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
