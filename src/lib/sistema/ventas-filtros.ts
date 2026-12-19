import { aplicarBusqueda } from "./busqueda.ts";
import {
  aplicarFiltros,
  filtrosListado,
  type FiltrosListado,
} from "./demo-ruc.ts";

/** PT-14.6: filtros del listado de ventas; la exportación a Excel usa los mismos. */
export const estadosVenta = {
  por_cobrar: "Por cobrar",
  pagada: "Sin saldo",
  anulada: "Anulada",
} as const;
export const comprobantesVenta = {
  interno: "Interna (sin facturar)",
  por_emitir: "Por emitir en SUNAT",
  en_tramite: "En trámite",
  emitido: "Emitida en SUNAT",
  anulado: "Con nota de crédito",
} as const;
export type FiltrosVentas = FiltrosListado & {
  buscar: string;
  estado: "" | keyof typeof estadosVenta;
  comprobante: "" | keyof typeof comprobantesVenta;
};

export function filtrosVentas(
  params: Record<string, string | string[] | undefined>,
): FiltrosVentas {
  const uno = (k: string) => {
    const v = params[k];
    return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
  };
  const opcion = <T extends object>(k: string, opciones: T) =>
    Object.hasOwn(opciones, uno(k)) ? (uno(k) as keyof T & string) : "";
  return {
    ...filtrosListado(params),
    buscar: uno("buscar").slice(0, 80),
    estado: opcion("estado", estadosVenta),
    comprobante: opcion("comprobante", comprobantesVenta),
  };
}

type Consulta = {
  eq: (columna: string, valor: unknown) => Consulta;
  gt: (columna: string, valor: unknown) => Consulta;
  lte: (columna: string, valor: unknown) => Consulta;
  is: (columna: string, valor: null) => Consulta;
  not: (columna: string, operador: string, valor: null) => Consulta;
};

/** Aplica todos los filtros a una consulta de `ventas_demo_ruc_erp`. */
export function aplicarFiltrosVentas<T>(consulta: T, f: FiltrosVentas): T {
  let q = aplicarBusqueda(
    aplicarFiltros(consulta, f, "registrada"),
    f.buscar,
  ) as unknown as Consulta;
  if (f.estado === "anulada") q = q.not("anulada", "is", null);
  else if (f.estado) {
    q = q.is("anulada", null);
    q = f.estado === "por_cobrar" ? q.gt("saldo", 0) : q.lte("saldo", 0);
  }
  if (f.comprobante) q = q.eq("situacion", f.comprobante);
  return q as unknown as T;
}
