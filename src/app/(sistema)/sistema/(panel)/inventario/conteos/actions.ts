"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { accesoAccion } from "@/lib/sistema/acceso-accion";
import { registrarDenegado } from "@/lib/sistema/permisos";

export type EstadoConteo = { error: string; ok: string; lecturas: number };

const texto = z.string().trim();
const mensaje = (error: { code?: string; message: string }, defecto: string) =>
  error.code === "22023" || error.code === "42501" ? error.message : defecto;

const ruta = (id: string) => `/sistema/inventario/conteos/${id}`;

export async function abrirConteo(
  _anterior: EstadoConteo,
  form: FormData,
): Promise<EstadoConteo> {
  const { client } = await accesoAccion("conteo.registrar");
  const datos = z
    .object({
      id: z.uuid(),
      almacen: texto.min(1).max(40),
      categoria: texto.max(80),
      nota: texto.max(240),
    })
    .safeParse(Object.fromEntries(form));
  if (!datos.success)
    return {
      error:
        "Elige el almacén; la categoría admite 80 caracteres y la nota 240.",
      ok: "",
      lecturas: 0,
    };
  const { error } = await client.rpc("abrir_conteo_erp", {
    p_id: datos.data.id,
    p_almacen: datos.data.almacen,
    p_categoria: datos.data.categoria,
    p_nota: datos.data.nota,
  });
  if (error) await registrarDenegado(client, error);
  if (error)
    return {
      error: mensaje(error, "No se pudo abrir el conteo. Reintenta."),
      ok: "",
      lecturas: 0,
    };
  redirect(ruta(datos.data.id));
}

export async function registrarLectura(
  anterior: EstadoConteo,
  form: FormData,
): Promise<EstadoConteo> {
  const { client } = await accesoAccion("conteo.registrar");
  const datos = z
    .object({
      id: z.uuid(),
      codigo: texto.min(1).max(250),
      cantidad: texto.regex(/^\d{1,10}(\.\d{1,4})?$/),
      modo: z.enum(["sumar", "reemplazar"]),
    })
    .safeParse(Object.fromEntries(form));
  if (!datos.success)
    return {
      error:
        "Escanea o escribe el código y una cantidad de cero o más (hasta 4 decimales).",
      ok: "",
      lecturas: anterior.lecturas,
    };
  const { data, error } = await client.rpc("registrar_conteo_erp", {
    p_conteo: datos.data.id,
    p_codigo: datos.data.codigo,
    p_cantidad: datos.data.cantidad,
    p_sumar: datos.data.modo === "sumar",
  });
  if (error) await registrarDenegado(client, error);
  if (error)
    return {
      error: mensaje(error, "No se pudo registrar la lectura. Reintenta."),
      ok: "",
      lecturas: anterior.lecturas,
    };
  const r = z
    .object({ nombre: z.string(), contado: z.coerce.number() })
    .safeParse(data);
  revalidatePath(ruta(datos.data.id));
  return {
    error: "",
    ok: r.success
      ? `${r.data.nombre}: ${new Intl.NumberFormat("es-PE", { maximumFractionDigits: 4 }).format(r.data.contado)} contados.`
      : "Lectura registrada.",
    lecturas: anterior.lecturas + 1,
  };
}

async function accionConteo(
  rpc: "cerrar_conteo_erp" | "aprobar_conteo_erp" | "anular_conteo_erp",
  form: FormData,
  ok: string,
): Promise<EstadoConteo> {
  const { client } = await accesoAccion(
    rpc === "cerrar_conteo_erp"
      ? "conteo.registrar"
      : rpc === "aprobar_conteo_erp"
        ? "conteo.aprobar"
        : "conteo.anular",
  );
  const datos = z
    .object({
      id: z.uuid(),
      motivo: texto.max(240).default(""),
      pendientes: z.enum(["si", "no"]).default("no"),
    })
    .safeParse(Object.fromEntries(form));
  if (!datos.success)
    return { error: "Solicitud inválida.", ok: "", lecturas: 0 };
  const { id, motivo, pendientes } = datos.data;
  const { error } =
    rpc === "cerrar_conteo_erp"
      ? await client.rpc(rpc, {
          p_id: id,
          p_pendientes_cero: pendientes === "si",
        })
      : rpc === "anular_conteo_erp"
        ? await client.rpc(rpc, { p_id: id, p_motivo: motivo })
        : await client.rpc(rpc, { p_id: id });
  if (error) await registrarDenegado(client, error);
  if (error)
    return {
      error: mensaje(error, "No se pudo completar la operación. Reintenta."),
      ok: "",
      lecturas: 0,
    };
  revalidatePath(ruta(id));
  revalidatePath("/sistema/inventario/conteos");
  return { error: "", ok, lecturas: 0 };
}

export async function cerrarConteo(_anterior: EstadoConteo, form: FormData) {
  return accionConteo("cerrar_conteo_erp", form, "Captura cerrada.");
}
export async function aprobarConteo(_anterior: EstadoConteo, form: FormData) {
  return accionConteo(
    "aprobar_conteo_erp",
    form,
    "Conteo aprobado: el stock quedó igual a lo contado.",
  );
}
export async function anularConteo(_anterior: EstadoConteo, form: FormData) {
  return accionConteo("anular_conteo_erp", form, "Conteo anulado.");
}
