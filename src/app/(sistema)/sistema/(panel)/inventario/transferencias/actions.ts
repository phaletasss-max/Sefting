"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { accesoAccion } from "@/lib/sistema/acceso-accion";
import { registrarDenegado } from "@/lib/sistema/permisos";

export type EstadoFormulario = { error: string; ok: string };
export type OpcionProducto = {
  producto_id: string;
  nombre: string;
  unidad: string;
  existencia: number;
};

const texto = z.string().trim();
const cantidad = texto
  .regex(/^\d{1,10}(\.\d{1,4})?$/)
  .refine((valor) => Number(valor) > 0);

const mensaje = (error: { code?: string; message: string }, defecto: string) =>
  error.code === "22023" || error.code === "42501" ? error.message : defecto;

export async function buscarProductosTransferencia(
  _anterior: { error: string; opciones: OpcionProducto[] },
  form: FormData,
) {
  const { client } = await accesoAccion("transferencia.enviar");
  const datos = z
    .object({ q: texto.min(1).max(80), origen: texto.min(1).max(40) })
    .safeParse(Object.fromEntries(form));
  if (!datos.success)
    return {
      error: "Elige el almacén de origen y escribe el nombre o código.",
      opciones: [],
    };
  const { data, error } = await client.rpc("buscar_stock_erp", {
    p_termino: datos.data.q,
  });
  const filas = z
    .array(
      z.object({
        producto_id: z.string(),
        nombre: z.string(),
        unidad: z.string(),
        almacen: z.string(),
        existencia: z.union([z.number(), z.string()]).transform(Number),
      }),
    )
    .safeParse(data);
  if (error || !filas.success)
    return { error: "No se pudieron consultar los productos.", opciones: [] };
  const opciones = filas.data
    .filter((fila) => fila.almacen === datos.data.origen && fila.existencia > 0)
    .map(({ producto_id, nombre, unidad, existencia }) => ({
      producto_id,
      nombre,
      unidad,
      existencia,
    }));
  return {
    error: opciones.length ? "" : "No hay stock de ese producto en el origen.",
    opciones,
  };
}

export async function enviarTransferencia(
  _anterior: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
  const { client } = await accesoAccion("transferencia.enviar");
  const cantidades = form.getAll("cantidad");
  const datos = z
    .object({
      id: z.uuid(),
      origen: texto.min(1).max(40),
      destino: texto.min(1).max(40),
      nota: texto.max(240),
      lineas: z
        .array(z.object({ producto: texto.min(1).max(250), cantidad }))
        .min(1)
        .max(50),
    })
    .safeParse({
      id: form.get("id"),
      origen: form.get("origen"),
      destino: form.get("destino"),
      nota: form.get("nota") ?? "",
      lineas: form
        .getAll("producto")
        .map((producto, i) => ({ producto, cantidad: cantidades[i] })),
    });
  if (!datos.success)
    return {
      error:
        "Elige origen y destino, y agrega al menos un repuesto con cantidad mayor que cero (hasta 4 decimales).",
      ok: "",
    };
  if (datos.data.origen === datos.data.destino)
    return { error: "El origen y el destino deben ser distintos.", ok: "" };
  const { error } = await client.rpc("enviar_transferencia_erp", {
    p_id: datos.data.id,
    p_origen: datos.data.origen,
    p_destino: datos.data.destino,
    p_lineas: datos.data.lineas,
    p_nota: datos.data.nota,
  });
  if (error) await registrarDenegado(client, error);
  if (error)
    return {
      error: mensaje(error, "No se pudo enviar la transferencia. Reintenta."),
      ok: "",
    };
  revalidatePath("/sistema/inventario/transferencias");
  return {
    error: "",
    ok: "Transferencia enviada: queda en tránsito hasta que el destino la reciba.",
  };
}

export async function recibirTransferencia(
  _anterior: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
  const { client } = await accesoAccion("transferencia.recibir");
  const recibidas = form.getAll("recibida");
  const datos = z
    .object({
      id: z.uuid(),
      nota: texto.max(240),
      lineas: z
        .array(
          z.object({
            producto: texto.min(1).max(250),
            recibida: texto.regex(/^\d{1,10}(\.\d{1,4})?$/),
          }),
        )
        .max(50),
    })
    .safeParse({
      id: form.get("id"),
      nota: form.get("nota") ?? "",
      lineas: form
        .getAll("producto")
        .map((producto, i) => ({ producto, recibida: recibidas[i] })),
    });
  if (!datos.success)
    return {
      error:
        "Indica la cantidad recibida de cada repuesto (cero o más, hasta 4 decimales).",
      ok: "",
    };
  const { data, error } = await client.rpc("recibir_transferencia_erp", {
    p_id: datos.data.id,
    p_lineas: datos.data.lineas,
    p_nota: datos.data.nota,
  });
  if (error) await registrarDenegado(client, error);
  if (error)
    return {
      error: mensaje(error, "No se pudo registrar la recepción. Reintenta."),
      ok: "",
    };
  revalidatePath("/sistema/inventario/transferencias");
  return {
    error: "",
    ok:
      data === "recibida_con_diferencias"
        ? "Recepción registrada con diferencias: lo faltante quedó como merma."
        : "Recepción registrada.",
  };
}

export async function anularTransferencia(
  _anterior: EstadoFormulario,
  form: FormData,
): Promise<EstadoFormulario> {
  const { client } = await accesoAccion("transferencia.anular");
  const datos = z
    .object({ id: z.uuid(), motivo: texto.min(3).max(240) })
    .safeParse(Object.fromEntries(form));
  if (!datos.success)
    return { error: "Escribe el motivo (3 a 240 caracteres).", ok: "" };
  const { error } = await client.rpc("anular_transferencia_erp", {
    p_id: datos.data.id,
    p_motivo: datos.data.motivo,
  });
  if (error) await registrarDenegado(client, error);
  if (error)
    return {
      error: mensaje(error, "No se pudo anular la transferencia. Reintenta."),
      ok: "",
    };
  revalidatePath("/sistema/inventario/transferencias");
  return { error: "", ok: "Transferencia anulada: el stock volvió al origen." };
}
