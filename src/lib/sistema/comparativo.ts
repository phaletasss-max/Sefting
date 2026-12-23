/** Comparativo de 12 meses (PT-35.2), con los mismos cortes de Estados financieros. */
import { estadoResultados, type EstadosFinancieros } from "./contabilidad.ts";

export const conceptos = {
  ventas: "Ventas netas",
  costo: "Costo",
  bruta: "Utilidad bruta",
  gastos: "Gastos de operación",
  operacion: "Resultado de operación",
  resultado: "Resultado del mes",
} as const;
export type Concepto = keyof typeof conceptos;
export type MesComparado = { periodo: string } & Record<Concepto, number>;

const centimos = (v: number) => Math.round(v * 100) / 100;

export const moverMes = (periodo: string, meses: number) => {
  const [a, m] = periodo.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1 + meses, 1)).toISOString().slice(0, 7);
};

/** Cada consulta trae un mes y el anterior: 7 consultas cubren 13 meses. */
export const periodosConsulta = (periodo: string) =>
  [0, 2, 4, 6, 8, 10, 12].map((n) => moverMes(periodo, -n));

function resumir(
  periodo: string,
  e: EstadosFinancieros,
  i: 0 | 1,
): MesComparado {
  const lineas = estadoResultados(e);
  const corte = (texto: string) =>
    lineas.find((l) => l.texto === texto && l.nivel !== "cuenta")?.valores[i] ??
    0;
  const ventas = corte("Ventas netas"),
    bruta = corte("Utilidad bruta"),
    operacion = corte("Resultado de operación");
  return {
    periodo,
    ventas,
    costo: centimos(ventas - bruta),
    bruta,
    gastos: centimos(bruta - operacion),
    operacion,
    resultado: lineas.at(-1)?.valores[i] ?? 0,
  };
}

/** De más antiguo a más reciente: 12 meses y, primero, el mismo mes del año anterior. */
export function compararMeses(periodo: string, datos: EstadosFinancieros[]) {
  const meses = datos.flatMap((e, k) => [
    resumir(moverMes(periodo, -2 * k), e, 0),
    resumir(moverMes(periodo, -2 * k - 1), e, 1),
  ]);
  return meses.slice(0, 13).reverse();
}

/** Variación en porcentaje; null si no hay con qué comparar. */
export const variacion = (actual: number, antes: number) =>
  antes === 0
    ? null
    : Math.round(((actual - antes) / Math.abs(antes)) * 1000) / 10;
