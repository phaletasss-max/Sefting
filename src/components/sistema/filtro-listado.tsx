import type { ReactNode } from "react";
import type { FiltrosListado } from "@/lib/sistema/demo-ruc";

/**
 * Filtros comunes de un listado (PT-13.1): vista Demo/RUC y rango de fechas, por GET para
 * que la URL conserve los filtros y la exportación a Excel use los mismos.
 *
 * - `demoRuc={false}` oculta la vista Demo/RUC en listados sin comprobantes (compras, caja).
 * - `fechas={false}` oculta el rango de fechas.
 * - `ocultos`: otros parámetros que deben conservarse (p. ej. una búsqueda).
 * - `children`: campos extra del listado (búsqueda, estado…), dentro del mismo formulario.
 * - `exportar`: ruta ya armada con `rutaExportar()`; muestra el botón «Exportar a Excel».
 */
export function FiltroListado({
  filtros,
  demoRuc = true,
  fechas = true,
  ocultos = {},
  exportar,
  children,
}: {
  filtros: Partial<FiltrosListado>;
  demoRuc?: boolean;
  fechas?: boolean;
  ocultos?: Record<string, string>;
  exportar?: string;
  children?: ReactNode;
}) {
  return (
    <form method="get" className="erp-form">
      {Object.entries(ocultos).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <div className="flex flex-wrap items-end gap-3">
        {demoRuc && (
          <label>
            Vista{" "}
            <select name="vista" defaultValue={filtros.vista ?? "demo"}>
              <option value="demo">General (todas las ventas)</option>
              <option value="ruc">Declaración (emitidas en SUNAT)</option>
            </select>
          </label>
        )}
        {fechas && (
          <>
            <label>
              Desde{" "}
              <input type="date" name="desde" defaultValue={filtros.desde} />
            </label>
            <label>
              Hasta{" "}
              <input type="date" name="hasta" defaultValue={filtros.hasta} />
            </label>
          </>
        )}
        {children}
        <button className="btn btn-outline">Filtrar</button>
        {exportar && (
          <a className="btn btn-outline" href={exportar}>
            Exportar a Excel
          </a>
        )}
      </div>
    </form>
  );
}
