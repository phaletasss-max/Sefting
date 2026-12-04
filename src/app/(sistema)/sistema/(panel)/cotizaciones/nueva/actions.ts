"use server";
import { z } from "zod";
import { notFound } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
import {
  opcionesCatalogo,
  type ResultadoCatalogo,
} from "@/lib/sistema/cotizaciones-catalogo";
export async function buscarCatalogoCotizacion(
  _previo: ResultadoCatalogo,
  form: FormData,
): Promise<ResultadoCatalogo> {
  const { client, profile } = await requireAccess();
  if (!["admin", "vendedor"].includes(profile.rol)) notFound();
  const consulta = z
    .object({
      termino: z
        .string()
        .trim()
        .min(2)
        .max(80)
        .regex(/^[^%_\\]+$/),
      tipo: z.enum(["almacenable", "servicio"]),
    })
    .safeParse(Object.fromEntries(form));
  if (!consulta.success)
    return {
      opciones: [],
      aviso: "Escribe entre 2 y 80 caracteres sin comodines.",
      stockDisponible: false,
    };
  const { termino, tipo } = consulta.data;
  const [catalogo, stock] = await Promise.all([
    client.rpc("listar_productos_erp", {
      p_tipo: tipo,
      p_termino: termino,
      p_limite: 30,
      p_desde: 0,
    }),
    tipo === "almacenable"
      ? client.rpc("buscar_stock_erp", { p_termino: termino })
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (catalogo.error)
    return {
      opciones: [],
      aviso: "No se pudo consultar el catálogo.",
      stockDisponible: false,
    };
  const opciones = opcionesCatalogo(catalogo.data, stock.data);
  return {
    opciones,
    aviso: opciones.length
      ? stock.error
        ? "Catálogo disponible; no se pudo consultar el stock."
        : "Resultados activos; afina la búsqueda si falta un artículo."
      : "Sin artículos activos para esta búsqueda.",
    stockDisponible: tipo === "almacenable" && !stock.error,
  };
}
