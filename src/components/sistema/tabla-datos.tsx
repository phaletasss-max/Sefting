"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import {
  ChevronDown,
  ChevronUp,
  Columns3,
  Download,
  Filter,
} from "lucide-react";
import {
  csvDeTabla,
  filtrarFilas,
  hojaDeTabla,
  ordenarFilas,
  sumarColumnas,
  type ColumnaTabla,
  type FilaTabla,
  type FiltrosTabla,
  type OrdenTabla,
  type ValorTabla,
} from "@/lib/sistema/tabla";
import { crearXlsx } from "@/lib/sistema/xlsx";

const importe = new Intl.NumberFormat("es-PE", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const esNumero = (c: ColumnaTabla) =>
  c.tipo === "dinero" || c.tipo === "numero";

function mostrar(valor: ValorTabla | undefined, columna: ColumnaTabla) {
  if (valor === null || valor === undefined || valor === "") return "";
  if (columna.tipo === "dinero") return importe.format(Number(valor));
  if (columna.tipo === "fecha")
    return String(valor).slice(0, 10).split("-").reverse().join("/");
  return String(valor);
}

const aviso = "sefting-columnas";

/** Columnas ocultas que eligió la persona en este navegador (null = las de fábrica). */
export function useColumnasOcultas(id: string, inicial: string[]) {
  const clave = `sefting-columnas-${id}`;
  const guardado = useSyncExternalStore(
    (cambio) => {
      window.addEventListener("storage", cambio);
      window.addEventListener(aviso, cambio);
      return () => {
        window.removeEventListener("storage", cambio);
        window.removeEventListener(aviso, cambio);
      };
    },
    () => {
      try {
        return window.localStorage.getItem(clave);
      } catch {
        return null;
      }
    },
    () => null,
  );
  const ocultas = guardado === null ? inicial : guardado.split(",");
  const guardar = (lista: string[] | null) => {
    try {
      if (lista === null) window.localStorage.removeItem(clave);
      else window.localStorage.setItem(clave, lista.join(","));
    } catch {
      // Sin almacenamiento (modo privado) la elección no se conserva.
    }
    window.dispatchEvent(new Event(aviso));
  };
  return { ocultas: new Set(ocultas), guardar };
}

/** Menú con una casilla por columna; siempre queda al menos una visible. */
export function SelectorColumnas({
  columnas,
  ocultas,
  guardar,
}: {
  columnas: { id: string; titulo: string }[];
  ocultas: Set<string>;
  guardar: (lista: string[] | null) => void;
}) {
  const visibles = columnas.filter((c) => !ocultas.has(c.id)).length;
  return (
    <details className="erp-menu-columnas">
      <summary className="btn btn-outline">
        <Columns3 size={16} aria-hidden="true" />
        Columnas
      </summary>
      <fieldset>
        <legend className="sr-only">Columnas visibles</legend>
        {columnas.map((c) => {
          const visible = !ocultas.has(c.id);
          return (
            <label key={c.id}>
              <input
                type="checkbox"
                checked={visible}
                disabled={visible && visibles === 1}
                onChange={() => {
                  const nuevas = new Set(ocultas);
                  if (visible) nuevas.add(c.id);
                  else nuevas.delete(c.id);
                  guardar([...nuevas]);
                }}
              />
              {c.titulo}
            </label>
          );
        })}
        <button
          type="button"
          className="underline text-sm"
          onClick={() => guardar(null)}
        >
          Restablecer
        </button>
      </fieldset>
    </details>
  );
}

function descargar(contenido: BlobPart, tipo: string, nombre: string) {
  const url = URL.createObjectURL(new Blob([contenido], { type: tipo }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Tabla de datos del panel (PT-33.5): busca, filtra por columna, ordena, elige columnas, suma y
 * exporta lo que se ve (mismas filas, columnas y orden) a Excel o CSV. Recibe todas las filas.
 */
export function TablaDatos({
  id,
  titulo,
  columnas,
  filas,
  archivo,
  vacio = "Sin datos en este periodo.",
}: {
  id: string;
  /** Describe la tabla para lectores de pantalla y nombra la hoja de Excel. */
  titulo: string;
  columnas: ColumnaTabla[];
  filas: FilaTabla[];
  /** Nombre del archivo sin extensión. */
  archivo: string;
  vacio?: string;
}) {
  const { ocultas, guardar } = useColumnasOcultas(
    id,
    columnas.filter((c) => c.oculta).map((c) => c.id),
  );
  const [busqueda, setBusqueda] = useState("");
  const [filtros, setFiltros] = useState<FiltrosTabla>({});
  const [verFiltros, setVerFiltros] = useState(false);
  const [orden, setOrden] = useState<OrdenTabla>(null);
  const [pagina, setPagina] = useState(0);
  const [porPagina, setPorPagina] = useState(50);

  const visibles = columnas.filter((c) => !ocultas.has(c.id));
  const resultado = useMemo(
    () =>
      ordenarFilas(
        filtrarFilas(filas, columnas, busqueda, filtros),
        columnas,
        orden,
      ),
    [filas, columnas, busqueda, filtros, orden],
  );
  const opciones = useMemo(
    () =>
      Object.fromEntries(
        columnas
          .filter((c) => c.tipo === "opcion")
          .map((c) => [
            c.id,
            [...new Set(filas.map((f) => String(f[c.id] ?? "")))]
              .filter(Boolean)
              .sort((a, b) => a.localeCompare(b, "es")),
          ]),
      ),
    [columnas, filas],
  );
  const totales = sumarColumnas(resultado, visibles);
  const conTotales = resultado.length > 0 && Object.keys(totales).length > 0;
  const activos = Object.values(filtros).filter(Boolean).length;
  const paginas = Math.max(1, Math.ceil(resultado.length / porPagina));
  const actual = Math.min(pagina, paginas - 1);
  const enPantalla = resultado.slice(
    actual * porPagina,
    (actual + 1) * porPagina,
  );

  const filtrar = (clave: string, valor: string) => {
    setFiltros((f) => ({ ...f, [clave]: valor }));
    setPagina(0);
  };
  const ordenarPor = (columna: string) => {
    setOrden((o) =>
      o?.columna !== columna
        ? { columna, descendente: false }
        : o.descendente
          ? null
          : { columna, descendente: true },
    );
    setPagina(0);
  };
  const campo = (c: ColumnaTabla, clave: string, etiqueta: string) => (
    <input
      type={c.tipo === "fecha" ? "date" : "text"}
      inputMode={esNumero(c) ? "decimal" : undefined}
      placeholder={esNumero(c) ? etiqueta : undefined}
      aria-label={`${c.titulo}: ${etiqueta.toLowerCase()}`}
      value={filtros[clave] ?? ""}
      onChange={(e) => filtrar(clave, e.target.value)}
    />
  );

  if (filas.length === 0) return <p>{vacio}</p>;
  return (
    <div className="erp-tabla-datos">
      <div className="erp-barra erp-tabla-controles">
        <input
          type="search"
          value={busqueda}
          placeholder="Buscar en la tabla"
          aria-label={`Buscar en ${titulo}`}
          onChange={(e) => {
            setBusqueda(e.target.value);
            setPagina(0);
          }}
        />
        <button
          type="button"
          className="btn btn-outline"
          aria-pressed={verFiltros}
          onClick={() => setVerFiltros((v) => !v)}
        >
          <Filter size={16} aria-hidden="true" />
          Filtros{activos > 0 && ` (${activos})`}
        </button>
        <SelectorColumnas
          columnas={columnas}
          ocultas={ocultas}
          guardar={guardar}
        />
        {(activos > 0 || busqueda || orden) && (
          <button
            type="button"
            className="underline text-sm"
            onClick={() => {
              setBusqueda("");
              setFiltros({});
              setOrden(null);
              setPagina(0);
            }}
          >
            Limpiar
          </button>
        )}
        <span className="erp-tabla-exportar">
          <button
            type="button"
            className="btn btn-outline"
            disabled={resultado.length === 0}
            onClick={() =>
              descargar(
                crearXlsx([hojaDeTabla(titulo, visibles, resultado)]),
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                `${archivo}.xlsx`,
              )
            }
          >
            <Download size={16} aria-hidden="true" />
            Excel
          </button>
          <button
            type="button"
            className="btn btn-outline"
            disabled={resultado.length === 0}
            onClick={() =>
              descargar(
                csvDeTabla(visibles, resultado),
                "text/csv;charset=utf-8",
                `${archivo}.csv`,
              )
            }
          >
            CSV
          </button>
        </span>
      </div>
      <div className="erp-table-wrap">
        <table className="erp-table">
          <caption className="sr-only">{titulo}</caption>
          <thead>
            <tr>
              {visibles.map((c) => {
                const sentido = orden?.columna === c.id ? orden : null;
                return (
                  <th
                    key={c.id}
                    scope="col"
                    className={esNumero(c) ? "erp-num" : undefined}
                    aria-sort={
                      sentido
                        ? sentido.descendente
                          ? "descending"
                          : "ascending"
                        : "none"
                    }
                  >
                    <button
                      type="button"
                      className="erp-orden"
                      onClick={() => ordenarPor(c.id)}
                    >
                      {c.titulo}
                      {sentido &&
                        (sentido.descendente ? (
                          <ChevronDown size={14} aria-hidden="true" />
                        ) : (
                          <ChevronUp size={14} aria-hidden="true" />
                        ))}
                    </button>
                  </th>
                );
              })}
            </tr>
            {verFiltros && (
              <tr className="erp-tabla-filtros">
                {visibles.map((c) => (
                  <td key={c.id}>
                    {c.tipo === "opcion" ? (
                      <select
                        aria-label={`Filtrar ${c.titulo}`}
                        value={filtros[c.id] ?? ""}
                        onChange={(e) => filtrar(c.id, e.target.value)}
                      >
                        <option value="">Todos</option>
                        {opciones[c.id].map((o) => (
                          <option key={o}>{o}</option>
                        ))}
                      </select>
                    ) : esNumero(c) || c.tipo === "fecha" ? (
                      <span>
                        {campo(c, `${c.id}:desde`, "Desde")}
                        {campo(c, `${c.id}:hasta`, "Hasta")}
                      </span>
                    ) : (
                      campo(c, c.id, "Contiene")
                    )}
                  </td>
                ))}
              </tr>
            )}
          </thead>
          <tbody>
            {enPantalla.map((f, i) => (
              <tr key={actual * porPagina + i}>
                {visibles.map((c) => {
                  const ruta = c.enlace ? f[c.enlace] : null;
                  const contenido = mostrar(f[c.id], c);
                  return (
                    <td
                      key={c.id}
                      className={
                        esNumero(c)
                          ? "erp-num"
                          : /^S{1,18}$/.test(contenido)
                            ? "whitespace-nowrap"
                            : undefined
                      }
                    >
                      {typeof ruta === "string" && ruta.startsWith("/") ? (
                        <Link className="underline" href={ruta}>
                          {contenido}
                        </Link>
                      ) : (
                        contenido
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
            {resultado.length === 0 && (
              <tr>
                <td colSpan={visibles.length}>
                  Ninguna fila coincide con los filtros.
                </td>
              </tr>
            )}
          </tbody>
          {conTotales && (
            <tfoot>
              <tr>
                {visibles.map((c, i) => (
                  <td
                    key={c.id}
                    className={esNumero(c) ? "erp-num" : undefined}
                  >
                    {c.total
                      ? importe.format(totales[c.id])
                      : i === 0
                        ? "Total"
                        : ""}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <div className="erp-barra erp-tabla-pie">
        <p className="erp-muted text-sm" role="status">
          {resultado.length === filas.length
            ? `${filas.length} filas`
            : `${resultado.length} de ${filas.length} filas`}
        </p>
        {resultado.length > 50 && (
          <>
            <label className="text-sm">
              Por página{" "}
              <select
                value={porPagina}
                onChange={(e) => {
                  setPorPagina(Number(e.target.value));
                  setPagina(0);
                }}
              >
                <option value={50}>50</option>
                <option value={200}>200</option>
                <option value={100000}>Todas</option>
              </select>
            </label>
            {paginas > 1 && (
              <nav className="erp-barra" aria-label={`Páginas de ${titulo}`}>
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={actual === 0}
                  onClick={() => setPagina(actual - 1)}
                >
                  Anterior
                </button>
                <span className="text-sm">
                  {actual + 1} de {paginas}
                </span>
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={actual === paginas - 1}
                  onClick={() => setPagina(actual + 1)}
                >
                  Siguiente
                </button>
              </nav>
            )}
          </>
        )}
      </div>
    </div>
  );
}
