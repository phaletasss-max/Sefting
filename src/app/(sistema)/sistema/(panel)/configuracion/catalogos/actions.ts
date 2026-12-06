"use server";

import { revalidatePath } from "next/cache";
import { requireAccess } from "@/lib/sistema/auth";
import { registrarDenegado } from "@/lib/sistema/permisos";
import {
  formularioCategoria,
  formularioPunto,
  formularioServicio,
} from "@/lib/sistema/catalogos";

export type EstadoCatalogo = { error: string; ok: string };
const ruta = "/sistema/configuracion/catalogos";

function mensaje(error: { code?: string; message: string }, otro: string) {
  return error.code === "22023" || error.code === "42501"
    ? `${error.message}.`
    : otro;
}

export async function guardarPunto(
  _prev: EstadoCatalogo,
  form: FormData,
): Promise<EstadoCatalogo> {
  const { client } = await requireAccess(true);
  const d = formularioPunto.safeParse(Object.fromEntries(form));
  if (!d.success)
    return { error: d.error.issues[0]?.message || "Revisa el punto.", ok: "" };
  const { error } = await client.rpc("guardar_punto_checklist_erp", {
    p_id: d.data.id || null,
    p_plantilla: d.data.plantilla,
    p_etiqueta: d.data.etiqueta,
    p_orden: d.data.orden,
    p_activo: d.data.activo,
  });
  if (error)
    return { error: mensaje(error, "No se pudo guardar el punto."), ok: "" };
  revalidatePath(ruta);
  revalidatePath("/sistema/taller", "layout");
  return {
    error: "",
    ok: d.data.id
      ? "Punto actualizado."
      : "Punto agregado: las actas nuevas ya lo piden.",
  };
}

export async function guardarServicio(
  _prev: EstadoCatalogo,
  form: FormData,
): Promise<EstadoCatalogo> {
  const { client } = await requireAccess(true);
  const d = formularioServicio.safeParse(Object.fromEntries(form));
  if (!d.success)
    return {
      error: d.error.issues[0]?.message || "Revisa el servicio.",
      ok: "",
    };
  const { error } = await client.rpc("guardar_servicio_catalogo_erp", {
    p_id: d.data.id,
    p_precio: d.data.precio === "" ? null : Number(d.data.precio),
    p_minutos: d.data.minutos === "" ? null : Number(d.data.minutos),
  });
  if (error)
    return {
      error: mensaje(error, "No se pudo guardar el servicio."),
      ok: "",
    };
  revalidatePath(ruta);
  return { error: "", ok: "Servicio actualizado." };
}

export async function guardarCategoria(
  _prev: EstadoCatalogo,
  form: FormData,
): Promise<EstadoCatalogo> {
  const { client } = await requireAccess(true);
  const d = formularioCategoria.safeParse(Object.fromEntries(form));
  if (!d.success)
    return {
      error: d.error.issues[0]?.message || "Revisa la categoría.",
      ok: "",
    };
  const { data, error } = await client.rpc("guardar_categoria_producto_erp", {
    p_id: d.data.id || null,
    p_nombre: d.data.nombre,
    p_activo: d.data.activo,
  });
  if (error) await registrarDenegado(client, error);
  if (error)
    return {
      error: mensaje(error, "No se pudo guardar la categoría."),
      ok: "",
    };
  revalidatePath(ruta);
  const productos = Number((data as { productos?: number })?.productos ?? 0);
  return {
    error: "",
    ok: productos
      ? `Categoría guardada; ${productos} artículo(s) pasaron al nuevo nombre.`
      : "Categoría guardada.",
  };
}
