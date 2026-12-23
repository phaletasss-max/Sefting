/**
 * Motor de las tablas de datos del panel (PT-33.5): buscar, filtrar, ordenar, sumar y exportar.
 * Sin dependencias de React para probarlo con node --test; la pantalla es `tabla-datos.tsx`.
 */
import type { FormatoCelda, Hoja } from "./xlsx.ts";

export type ValorTabla = string | number | null;
export type FilaTabla = Record<string, ValorTabla>;
export type ColumnaTabla = {
  id: string;
  titulo: string;
  /** «fecha» espera AAAA-MM-DD; «opcion» se filtra eligiendo de una lista. */
  tipo?: FormatoCelda | "opcion";
  /** Oculta al abrir; se puede mostrar desde «Columnas». */
  oculta?: boolean;
  /** Suma la columna sobre las filas filtradas. */
  total?: boolean;
  /** Campo de la fila con la ruta interna a la que lleva la celda. */
  enlace?: string;
  /** Ancho en Excel. */
  ancho?: number;
};
export type OrdenTabla = { columna: string; descendente: boolean } | null;
/** Filtros por columna; en números y fechas, «campo:desde» y «campo:hasta». */
export type FiltrosTabla = Record<string, string>;

export const textoPlano = (valor: ValorTabla | undefined) =>
  String(valor ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

const conRango = (tipo: ColumnaTabla["tipo"]) =>
  tipo === "dinero" || tipo === "numero" || tipo === "fecha";

function dentroDelRango(
  valor: ValorTabla | undefined,
  tipo: ColumnaTabla["tipo"],
  desde: string,
  hasta: string,
) {
  if (valor === null || valor === undefined || valor === "") return false;
  if (tipo === "fecha")
    return (
      (!desde || String(valor) >= desde) && (!hasta || String(valor) <= hasta)
    );
  const n = Number(valor);
  // Un límite a medio escribir («-», «1e») no oculta filas.
  const min = Number(desde.replace(",", "."));
  const max = Number(hasta.replace(",", "."));
  return (
    (!desde || Number.isNaN(min) || n >= min) &&
    (!hasta || Number.isNaN(max) || n <= max)
  );
}

export function filtrarFilas(
  filas: FilaTabla[],
  columnas: ColumnaTabla[],
  busqueda: string,
  filtros: FiltrosTabla,
): FilaTabla[] {
  const palabras = textoPlano(busqueda).split(/\s+/).filter(Boolean);
  return filas.filter((fila) => {
    if (palabras.length) {
      const todo = columnas.map((c) => textoPlano(fila[c.id])).join(" ");
      if (!palabras.every((p) => todo.includes(p))) return false;
    }
    return columnas.every((c) => {
      if (conRango(c.tipo)) {
        const desde = filtros[`${c.id}:desde`]?.trim() ?? "";
        const hasta = filtros[`${c.id}:hasta`]?.trim() ?? "";
        return (
          (!desde && !hasta) || dentroDelRango(fila[c.id], c.tipo, desde, hasta)
        );
      }
      const filtro = filtros[c.id] ?? "";
      if (!filtro) return true;
      return c.tipo === "opcion"
        ? String(fila[c.id] ?? "") === filtro
        : textoPlano(fila[c.id]).includes(textoPlano(filtro).trim());
    });
  });
}

export function ordenarFilas(
  filas: FilaTabla[],
  columnas: ColumnaTabla[],
  orden: OrdenTabla,
): FilaTabla[] {
  const columna = orden && columnas.find((c) => c.id === orden.columna);
  if (!orden || !columna) return filas;
  const numerica = columna.tipo === "dinero" || columna.tipo === "numero";
  const vacio = (v: ValorTabla | undefined) =>
    v === null || v === undefined || v === "";
  return [...filas].sort((a, b) => {
    const x = a[columna.id];
    const y = b[columna.id];
    // Las celdas vacías quedan al final en ambos sentidos.
    if (vacio(x) || vacio(y)) return Number(vacio(x)) - Number(vacio(y));
    const d = numerica
      ? Number(x) - Number(y)
      : String(x).localeCompare(String(y), "es", { numeric: true });
    return orden.descendente ? -d : d;
  });
}

/** Totales en céntimos enteros, para no arrastrar decimales. */
export function sumarColumnas(filas: FilaTabla[], columnas: ColumnaTabla[]) {
  const totales: Record<string, number> = {};
  for (const c of columnas)
    if (c.total)
      totales[c.id] =
        filas.reduce((s, f) => s + Math.round(Number(f[c.id] ?? 0) * 100), 0) /
        100;
  return totales;
}

const formatoDe = (tipo: ColumnaTabla["tipo"]): FormatoCelda | undefined =>
  tipo === "opcion" ? "texto" : tipo;

/** Hoja de Excel con exactamente las columnas y filas recibidas, y su fila de totales. */
export function hojaDeTabla(
  nombre: string,
  columnas: ColumnaTabla[],
  filas: FilaTabla[],
): Hoja {
  const totales = sumarColumnas(filas, columnas);
  const conTotal = filas.length > 0 && Object.keys(totales).length > 0;
  return {
    nombre,
    filtro: true,
    filtroHasta: filas.length + 1,
    anchos: columnas.map(
      (c) => c.ancho ?? (c.tipo && c.tipo !== "opcion" ? 14 : 24),
    ),
    formatos: columnas.map((c) => formatoDe(c.tipo)),
    negritas: conTotal ? [filas.length + 1] : [],
    filas: [
      columnas.map((c) => c.titulo),
      ...filas.map((f) => columnas.map((c) => f[c.id] ?? null)),
      ...(conTotal
        ? [
            columnas.map((c, i) =>
              c.total ? totales[c.id] : i === 0 ? "Total" : null,
            ),
          ]
        : []),
    ],
  };
}

/** CSV con «;» y BOM: Excel en español lo abre con sus columnas y tildes. */
export function csvDeTabla(columnas: ColumnaTabla[], filas: FilaTabla[]) {
  const celda = (valor: ValorTabla | undefined) => {
    if (typeof valor === "number") return String(valor);
    // Un texto que empieza como fórmula se neutraliza (inyección en hojas de cálculo).
    const texto = String(valor ?? "").replace(/^([=+\-@\t\r])/, "'$1");
    return /[";\r\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
  };
  return (
    "﻿" +
    [
      columnas.map((c) => celda(c.titulo)).join(";"),
      ...filas.map((f) => columnas.map((c) => celda(f[c.id])).join(";")),
    ].join("\r\n") +
    "\r\n"
  );
}
