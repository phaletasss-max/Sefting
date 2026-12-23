"use client";

import type { ReactNode } from "react";
import { SelectorColumnas, useColumnasOcultas } from "./tabla-datos";

/**
 * Selector de columnas para un listado que arma el servidor (con su paginación, filtros y
 * exportación propios). Las columnas van en el mismo orden que la tabla, sin celdas combinadas.
 */
export function TablaColumnas({
  id,
  columnas,
  children,
}: {
  /** Solo letras minúsculas y guiones: también es el selector de la hoja de estilo. */
  id: string;
  columnas: string[];
  children: ReactNode;
}) {
  const lista = columnas.map((titulo, i) => ({ id: String(i), titulo }));
  const { ocultas, guardar } = useColumnasOcultas(id, []);
  const reglas = lista
    .filter((c) => ocultas.has(c.id))
    .map(
      (c) =>
        `[data-columnas="${id}"] tr > :nth-child(${Number(c.id) + 1}){display:none}`,
    )
    .join("");
  return (
    <div data-columnas={id}>
      {reglas && <style>{reglas}</style>}
      <div className="erp-barra erp-tabla-controles">
        <SelectorColumnas
          columnas={lista}
          ocultas={ocultas}
          guardar={guardar}
        />
      </div>
      {children}
    </div>
  );
}
