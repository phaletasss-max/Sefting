/**
 * Filtro Demo/RUC y rango de fechas para listados (PT-13.1), sin dependencias de Next.
 *
 * Criterio (el mismo del dashboard): «ruc» = ventas con comprobante aceptado por SUNAT
 * en producción y sin nota de crédito aceptada; «demo» = todas. En la base lo resuelve
 * la vista `ventas_demo_ruc_erp` (columna `fiscal`).
 *
 * Uso en un listado nuevo:
 *   const f = filtrosListado(await searchParams);          // { vista, desde, hasta }
 *   let q = client.from("ventas_demo_ruc_erp").select("…");
 *   q = aplicarFiltros(q, f, "registrada");                 // fiscal + fechas (Lima)
 *   <FiltroListado filtros={f} />                           // @/components/sistema/filtro-listado
 *   <a href={rutaExportar("/sistema/ventas/exportar", f)}>   // misma consulta en Excel
 */
import { z } from "zod";

export type Vista = "demo" | "ruc";
export type FiltrosListado = { vista: Vista; desde: string; hasta: string };

const fecha = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => !Number.isNaN(Date.parse(s + "T00:00:00Z")))
  .catch("");

/** Lee vista, desde y hasta de los parámetros de la URL (valores inválidos se ignoran). */
export function filtrosListado(
  params: Record<string, string | string[] | undefined>,
): FiltrosListado {
  const uno = (k: string) => {
    const v = params[k];
    return Array.isArray(v) ? (v[0] ?? "") : (v ?? "");
  };
  let desde = fecha.parse(uno("desde"));
  let hasta = fecha.parse(uno("hasta"));
  if (desde && hasta && desde > hasta) [desde, hasta] = [hasta, desde];
  return { vista: uno("vista") === "ruc" ? "ruc" : "demo", desde, hasta };
}

/** Inicio del día en Lima (UTC−5, sin horario de verano) como instante ISO. */
export const inicioDiaLima = (dia: string) => `${dia}T00:00:00-05:00`;
/** Inicio del día siguiente en Lima, para filtrar «hasta» inclusive. */
export function finDiaLima(dia: string) {
  const d = new Date(dia + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + 1);
  return inicioDiaLima(d.toISOString().slice(0, 10));
}

type Filtrable = {
  eq: (columna: string, valor: unknown) => Filtrable;
  gte: (columna: string, valor: string) => Filtrable;
  lt: (columna: string, valor: string) => Filtrable;
};

/**
 * Aplica fechas y, si la consulta tiene columna `fiscal`, la vista RUC.
 * `columnaFecha` es la columna timestamptz del listado. Devuelve la misma consulta de
 * supabase-js (el tipo no se recalcula para no frenar al compilador).
 */
export function aplicarFiltros<T>(
  consulta: T,
  f: FiltrosListado,
  columnaFecha: string,
  conFiscal = true,
): T {
  let q = consulta as unknown as Filtrable;
  if (conFiscal && f.vista === "ruc") q = q.eq("fiscal", true);
  if (f.desde) q = q.gte(columnaFecha, inicioDiaLima(f.desde));
  if (f.hasta) q = q.lt(columnaFecha, finDiaLima(f.hasta));
  return q as unknown as T;
}

/** Parámetros de URL de los filtros (sin los vacíos ni la vista por defecto). */
export function parametrosFiltros(
  f: Partial<FiltrosListado> & Record<string, string | undefined>,
) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f))
    if (v && !(k === "vista" && v === "demo")) p.set(k, v);
  return p;
}

/** Ruta de exportación con los mismos filtros que el listado. */
export function rutaExportar(
  ruta: string,
  f: Partial<FiltrosListado> & Record<string, string | undefined>,
) {
  const p = parametrosFiltros(f).toString();
  return p ? `${ruta}?${p}` : ruta;
}
