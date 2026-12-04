"use server";

import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { rolesRegistrarVenta } from "@/lib/sistema/ventas";
import type { ResultadoBusqueda } from "./tipos";

const producto = z.object({
  producto_id: z.string(),
  nombre: z.string(),
  unidad: z.string(),
  almacen: z.string(),
  existencia: z.number(),
  precio: z.number(),
});

export async function buscarMostrador(
  _previo: ResultadoBusqueda,
  form: FormData,
): Promise<ResultadoBusqueda> {
  const { client, profile } = await requireAccess();
  if (!rolesRegistrarVenta.includes(profile.rol)) notFound();
  const termino = z
    .string()
    .trim()
    .min(2)
    .max(80)
    .safeParse(form.get("termino"));
  if (!termino.success)
    return { productos: [], aviso: "Escribe al menos dos caracteres." };
  const { data, error } = await client.rpc("buscar_productos_mostrador", {
    p_termino: termino.data,
  });
  const filas = z.array(producto).safeParse(data);
  if (error || !filas.success)
    return {
      productos: [],
      aviso: "No se pudo consultar el catálogo de mostrador.",
    };
  return {
    productos: filas.data,
    aviso: filas.data.length
      ? ""
      : "Sin coincidencias con stock y precio de venta.",
  };
}

const linea = z.object({
  producto: z.string().min(1).max(150),
  almacen: z.string().min(1).max(150),
  cantidad: z
    .string()
    .regex(/^\d{1,3}(\.\d{1,3})?$/)
    .refine((valor) => Number(valor) > 0),
  precio: z.string().regex(/^\d{1,6}(\.\d{1,2})?$/),
});

export async function guardarMostrador(
  _previo: { error: string },
  form: FormData,
) {
  const { client, profile } = await requireAccess();
  if (!rolesRegistrarVenta.includes(profile.rol)) notFound();
  const id = z.uuid().safeParse(form.get("id"));
  const dueño = z
    .union([z.uuid(), z.literal("")])
    .safeParse(form.get("cliente"));
  const productos = form.getAll("producto");
  const almacenes = form.getAll("almacen");
  const cantidades = form.getAll("cantidad");
  const precios = form.getAll("precio");
  const detalle = z
    .array(linea)
    .min(1)
    .max(20)
    .safeParse(
      productos.map((producto, i) => ({
        producto,
        almacen: almacenes[i],
        cantidad: cantidades[i],
        precio: precios[i],
      })),
    );
  if (!id.success || !dueño.success || !detalle.success)
    return { error: "Revisa el cliente, los productos y las cantidades." };
  const { data, error } = await client.rpc("crear_venta_mostrador", {
    p_id: id.data,
    p_cliente: dueño.data || null,
    p_items: detalle.data,
  });
  if (error || !data) {
    return {
      error:
        error?.code === "22023"
          ? "Ha cambiado el precio, el stock o los datos de la venta. Revisa el carrito y vuelve a consultar el catálogo."
          : "No se pudo confirmar la venta. Revisa las existencias y vuelve a intentar desde este formulario.",
    };
  }
  redirect(`/sistema/ventas/${data}`);
}

export async function anularMostrador(
  _previo: { error: string },
  form: FormData,
) {
  const { client } = await requireAccess(true);
  const data = z
    .object({ venta: z.uuid(), motivo: z.string().trim().min(3).max(240) })
    .safeParse(Object.fromEntries(form));
  if (!data.success) return { error: "Escribe el motivo de la anulación." };
  const { venta, motivo } = data.data;
  const { error } = await client.rpc("anular_venta_mostrador", {
    p_venta: venta,
    p_motivo: motivo,
  });
  if (error)
    return {
      error:
        "No se pudo anular la venta. Verifica que siga pendiente de cobro.",
    };
  redirect(`/sistema/ventas/${venta}?anulada=1`);
}

/** Consulta de solo lectura antes de retomar un carrito de esta pestaña. */
export async function verificarSuspendida(id: string) {
  const { client, profile } = await requireAccess();
  if (!rolesRegistrarVenta.includes(profile.rol)) notFound();
  const p = z.uuid().safeParse(id);
  if (!p.success) return { estado: "error" as const };
  const q = await client
    .from("ventas_taller")
    .select("id")
    .eq("id", p.data)
    .maybeSingle();
  if (q.error) return { estado: "error" as const };
  return { estado: q.data ? ("registrada" as const) : ("disponible" as const) };
}
