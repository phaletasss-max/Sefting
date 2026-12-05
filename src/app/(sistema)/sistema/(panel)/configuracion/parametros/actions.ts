"use server";

import { revalidatePath } from "next/cache";
import { requireAccess } from "@/lib/sistema/auth";
import {
  formularioParametros,
  formularioSerie,
} from "@/lib/sistema/parametros";

export type ValoresParametros = {
  vigencia_cotizacion_dias: string;
  descuento_maximo_porcentaje: string;
  medios_pago: string[];
  serie_factura: string;
  serie_boleta: string;
  serie_nc_factura: string;
  serie_nc_boleta: string;
};
export type EstadoParametros = {
  error: string;
  ok: string;
  intento: number;
  valores: ValoresParametros | null;
};
export type EstadoSimple = { error: string; ok: string };

const ruta = "/sistema/configuracion/parametros";
function mensaje(error: { code?: string; message: string }, otro: string) {
  return error.code === "22023" || error.code === "42501"
    ? `${error.message}.`
    : otro;
}

export async function guardarParametros(
  prev: EstadoParametros,
  form: FormData,
): Promise<EstadoParametros> {
  const { client } = await requireAccess(true);
  const texto = (k: string) => String(form.get(k) ?? "");
  const valores: ValoresParametros = {
    vigencia_cotizacion_dias: texto("vigencia_cotizacion_dias"),
    descuento_maximo_porcentaje: texto("descuento_maximo_porcentaje"),
    medios_pago: form.getAll("medios_pago").map(String),
    serie_factura: texto("serie_factura"),
    serie_boleta: texto("serie_boleta"),
    serie_nc_factura: texto("serie_nc_factura"),
    serie_nc_boleta: texto("serie_nc_boleta"),
  };
  const intento = prev.intento + 1;
  const d = formularioParametros.safeParse(valores);
  if (!d.success)
    return {
      error: d.error.issues[0]?.message || "Revisa los parámetros.",
      ok: "",
      intento,
      valores,
    };
  const { error } = await client.rpc("actualizar_parametros_erp", {
    p_datos: d.data,
  });
  if (error)
    return {
      error: mensaje(error, "No se pudo guardar. Inténtalo de nuevo."),
      ok: "",
      intento,
      valores,
    };
  revalidatePath(ruta);
  return {
    error: "",
    ok: "Parámetros guardados. Las cotizaciones y comprobantes nuevos ya los usan.",
    intento,
    valores: null,
  };
}

export async function fijarMetodoCosteo(
  _prev: EstadoSimple,
  form: FormData,
): Promise<EstadoSimple> {
  const { client } = await requireAccess(true);
  if (form.get("confirmar") !== "si")
    return {
      error: "Marca la casilla para confirmar que el método queda fijo.",
      ok: "",
    };
  const { error } = await client.rpc("fijar_metodo_costeo_erp", {
    p_metodo: "promedio_ponderado",
  });
  if (error)
    return { error: mensaje(error, "No se pudo fijar el método."), ok: "" };
  revalidatePath(ruta);
  return { error: "", ok: "Método de costeo fijado." };
}

export async function registrarSerie(
  _prev: EstadoSimple,
  form: FormData,
): Promise<EstadoSimple> {
  const { client } = await requireAccess(true);
  const d = formularioSerie.safeParse(Object.fromEntries(form));
  if (!d.success)
    return { error: d.error.issues[0]?.message || "Revisa la serie.", ok: "" };
  const { error } = await client.rpc("registrar_serie_cpe_erp", {
    p_ambiente: d.data.ambiente,
    p_serie: d.data.serie,
    p_siguiente: d.data.siguiente,
  });
  if (error)
    return { error: mensaje(error, "No se pudo guardar la serie."), ok: "" };
  revalidatePath(ruta);
  return {
    error: "",
    ok: `Serie ${d.data.serie} lista: el próximo comprobante será el número ${d.data.siguiente}.`,
  };
}
