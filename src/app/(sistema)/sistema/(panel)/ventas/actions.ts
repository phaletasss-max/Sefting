"use server";

import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import {
  mediosCobroVenta,
  mediosConOperacion,
  rolesRegistrarCobro,
  rolesRegistrarVenta,
} from "@/lib/sistema/ventas";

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
const idStock = z.string().max(150).optional();
const lineas = z
  .array(
    z
      .object({
        tipo: z.enum(["servicio", "repuesto"]),
        descripcion: z.string().trim().min(2).max(1000),
        cantidad,
        precio,
        producto_id: idStock,
        almacen: idStock,
      })
      .refine(
        ({ tipo, producto_id, almacen }) =>
          (!producto_id && !almacen) ||
          (tipo === "repuesto" && Boolean(producto_id && almacen)),
      ),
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
  const productos = form.getAll("producto_id");
  const almacenes = form.getAll("almacen");
  const detalle = lineas.safeParse(
    tipos.map((tipo, i) => ({
      tipo,
      descripcion: descripciones[i],
      cantidad: cantidades[i],
      precio: precios[i],
      producto_id: productos[i],
      almacen: almacenes[i],
    })),
  );
  if (!visita.success || !detalle.success)
    return { error: "Revisa las líneas de la venta y sus importes." };
  const { data, error } = await client.rpc("crear_venta_taller", {
    p_visita: visita.data,
    p_items: detalle.data,
  });
  if (error || !data) {
    if (
      error?.code === "22023" &&
      /Stock insuficiente|Almacén no disponible|Repuesto almacenable no disponible/.test(
        error.message,
      )
    ) {
      return {
        error:
          "Algún repuesto ya no tiene suficiente stock en el almacén elegido. Revisa la selección antes de registrar la venta.",
      };
    }
    return {
      error:
        error?.code === "22023"
          ? "Verifica que la cotización esté aprobada, que las líneas sumen su subtotal y que los repuestos vinculados tengan producto y almacén."
          : "No se pudo registrar la venta. Intenta nuevamente.",
    };
  }
  redirect(`/sistema/ventas/${data}`);
}

const stockRepuesto = z.object({
  producto_id: z.string().min(1).max(150),
  nombre: z.string(),
  unidad: z.string(),
  almacen: z.string().min(1).max(150),
  existencia: z.number(),
});

export async function buscarRepuestosVenta(termino: string) {
  const { client, profile } = await requireAccess();
  if (!rolesRegistrarVenta.includes(profile.rol)) notFound();
  const consulta = z.string().trim().min(1).max(80).safeParse(termino);
  if (!consulta.success)
    return { error: "Escribe el nombre o código del repuesto.", opciones: [] };

  const { data, error } = await client.rpc("buscar_stock_erp", {
    p_termino: consulta.data,
  });
  if (error)
    return { error: "No se pudo consultar el inventario.", opciones: [] };

  const opciones = (Array.isArray(data) ? data : [])
    .flatMap((fila) => {
      const validado = stockRepuesto.safeParse(fila);
      return validado.success && validado.data.existencia >= 0.001
        ? [validado.data]
        : [];
    })
    .slice(0, 40);
  return {
    error: opciones.length
      ? ""
      : "No hay resultados con existencias para esta búsqueda. Prueba con el código exacto del repuesto.",
    opciones,
  };
}

const cobro = z.object({
  id: z.uuid(),
  venta: z.uuid(),
  importe: precio.refine((valor) => Number(valor) > 0),
  medio: z.enum(["efectivo", "tarjeta", "transferencia", "yape", "plin"]),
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
  if (
    mediosConOperacion.includes(medio) &&
    !/^[A-Za-z0-9-]{3,40}$/.test(referencia)
  )
    return {
      error: `Escribe el número de operación de ${mediosCobroVenta[medio]} (de 3 a 40 letras o números).`,
    };
  const { error } = await client.rpc("registrar_cobro_taller", {
    p_id: id,
    p_venta: venta,
    p_importe: importe,
    p_medio: medio,
    p_referencia: referencia,
  });
  if (error?.code === "22023")
    return {
      error: /operación/.test(error.message)
        ? `${error.message}.`
        : "El importe supera el saldo disponible o el cobro ya fue registrado con otros datos. Actualiza la venta para revisar el saldo.",
    };
  if (error)
    return {
      error:
        "No se pudo confirmar el cobro. Puedes reintentar desde este formulario.",
    };
  redirect(`/sistema/ventas/${venta}?cobro=${id}#cobros`);
}
