"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import type { EstadoOrden } from "./actions";

const texto = z.string().trim();
const cantidad = texto
  .regex(/^\d{1,5}(\.\d{1,3})?$/)
  .refine((v) => Number(v) > 0);

function valores(form: FormData) {
  return Object.fromEntries(
    [...form.entries()].filter(
      (par): par is [string, string] => typeof par[1] === "string",
    ),
  );
}

/** Mensaje de la base si es de validación o permiso; si no, el genérico. */
function mensaje(error: { code?: string; message: string }, otro: string) {
  return error.code === "22023" || error.code === "42501"
    ? `${error.message}.`
    : otro;
}

function resultado(
  previo: EstadoOrden,
  datos: Record<string, string>,
  error: string,
  ok = "",
): EstadoOrden {
  return {
    error,
    ok,
    valores: error ? datos : null,
    intento: previo.intento + 1,
  };
}

function refrescar(visita: string) {
  revalidatePath(`/sistema/taller/visita/${visita}`);
  revalidatePath("/sistema/taller");
  revalidatePath("/sistema/inventario");
}

/**
 * Registra la salida de un repuesto para la orden (código 10 del kardex): de una reserva o un
 * repuesto adicional elegido por código y almacén. El id de la solicitud evita duplicados.
 */
export async function consumirRepuesto(
  previo: EstadoOrden,
  form: FormData,
): Promise<EstadoOrden> {
  const { client } = await requireAccess();
  const datos = valores(form);
  const parsed = z
    .object({
      visita: z.uuid(),
      orden: z.uuid(),
      solicitud: z.uuid(),
      reserva: z.union([z.uuid(), z.literal("")]).default(""),
      producto: texto.max(250).default(""),
      almacen: texto.max(150).default(""),
      cantidad,
      nota: texto.max(240).default(""),
    })
    .safeParse(datos);
  if (!parsed.success)
    return resultado(
      previo,
      datos,
      "Escribe una cantidad mayor que cero (hasta 3 decimales) y una nota de hasta 240 caracteres.",
    );
  const d = parsed.data;
  if (!d.reserva && (!d.producto || !d.almacen))
    return resultado(previo, datos, "Elige el repuesto y su almacén.");
  const { error } = await client.rpc("consumir_repuesto_ot", {
    p_id: d.solicitud,
    p_orden: d.orden,
    p_reserva: d.reserva || null,
    p_producto: d.reserva ? null : d.producto,
    p_almacen: d.reserva ? null : d.almacen,
    p_cantidad: d.cantidad,
    p_nota: d.nota,
  });
  if (error)
    return resultado(
      previo,
      datos,
      mensaje(error, "No se pudo registrar el consumo."),
    );
  refrescar(d.visita);
  return {
    ...resultado(previo, datos, "", "Consumo registrado en el kardex."),
    // Nueva solicitud para el siguiente consumo.
    valores: { solicitud: randomUUID() },
  };
}

/** Devuelve al almacén lo consumido que no se usó, con motivo. */
export async function devolverConsumo(
  previo: EstadoOrden,
  form: FormData,
): Promise<EstadoOrden> {
  const { client } = await requireAccess();
  const datos = valores(form);
  const parsed = z
    .object({
      visita: z.uuid(),
      consumo: z.uuid(),
      cantidad,
      motivo: texto.min(3).max(240),
    })
    .safeParse(datos);
  if (!parsed.success)
    return resultado(
      previo,
      datos,
      "Escribe la cantidad a devolver y el motivo (3 a 240 caracteres).",
    );
  const { error } = await client.rpc("devolver_consumo_ot", {
    p_consumo: parsed.data.consumo,
    p_cantidad: parsed.data.cantidad,
    p_motivo: parsed.data.motivo,
  });
  if (error)
    return resultado(
      previo,
      datos,
      mensaje(error, "No se pudo registrar la devolución."),
    );
  refrescar(parsed.data.visita);
  return resultado(previo, datos, "", "Devolución registrada en el kardex.");
}

export type RepuestoEncontrado = {
  producto_id: string;
  nombre: string;
  unidad: string;
  almacen: string;
  disponible: number;
  /** Id de la solicitud de consumo de este resultado. */
  solicitud: string;
};
export type BusquedaRepuesto = {
  termino: string;
  aviso: string;
  repuestos: RepuestoEncontrado[];
};

const filaStock = z.object({
  producto_id: z.string(),
  nombre: z.string(),
  unidad: z.string(),
  almacen: z.string(),
  existencia: z.coerce.number(),
});
const filaDisponible = z.object({
  producto_id: z.string(),
  almacen: z.string(),
  disponible: z.coerce.number(),
});

/** Busca repuestos del almacén para un consumo adicional (administración y ventas). */
export async function buscarRepuestoOrden(
  _previo: BusquedaRepuesto,
  form: FormData,
): Promise<BusquedaRepuesto> {
  const { client } = await requireAccess();
  const termino = texto.min(2).max(80).safeParse(form.get("termino"));
  if (!termino.success)
    return {
      termino: String(form.get("termino") ?? ""),
      aviso: "Escribe al menos dos caracteres del código o nombre.",
      repuestos: [],
    };
  const { data, error } = await client.rpc("buscar_stock_erp", {
    p_termino: termino.data,
  });
  const filas = z.array(filaStock).safeParse(data);
  if (error || !filas.success)
    return {
      termino: termino.data,
      aviso: "No se pudo consultar el almacén.",
      repuestos: [],
    };
  // PT-04.3: lo que se puede usar es el disponible (físico − reservado).
  const ids = [...new Set(filas.data.map((f) => f.producto_id))].slice(0, 100);
  const stock = ids.length
    ? await client.rpc("stock_disponible_erp", { p_productos: ids })
    : { data: [], error: null };
  const disponible = z.array(filaDisponible).safeParse(stock.data);
  if (stock.error || !disponible.success)
    return {
      termino: termino.data,
      aviso: "No se pudo consultar el disponible del almacén.",
      repuestos: [],
    };
  const repuestos = filas.data
    .map((f) => ({
      producto_id: f.producto_id,
      nombre: f.nombre,
      unidad: f.unidad,
      almacen: f.almacen,
      disponible:
        disponible.data.find(
          (d) => d.producto_id === f.producto_id && d.almacen === f.almacen,
        )?.disponible ?? 0,
      solicitud: randomUUID(),
    }))
    .filter((f) => f.disponible > 0)
    .slice(0, 20);
  return {
    termino: termino.data,
    aviso: repuestos.length ? "" : "Sin repuestos con stock.",
    repuestos,
  };
}
