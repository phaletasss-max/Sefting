import Link from "next/link";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import {
  diaKardex,
  fechaKardex,
  leerKardex,
  nombreTipoSunat,
  periodoKardex,
} from "@/lib/sistema/kardex";

const cantidad = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 4 });
const soles = new Intl.NumberFormat("es-PE", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const costo = new Intl.NumberFormat("es-PE", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 6,
});
const etiquetaAlmacen = (id: string) => (id === "principal" ? "Principal" : id);
type Stock = {
  producto_id: string;
  nombre: string;
  unidad: string;
  almacen: string;
  existencia: number;
};

export default async function KardexValorizado({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { client } = await requireAccess(true);
  const parametros = await searchParams;
  const q = z.string().trim().max(80).catch("").parse(parametros.q);
  const producto = z
    .string()
    .trim()
    .max(250)
    .catch("")
    .parse(parametros.producto);
  const almacen = z.string().max(150).catch("").parse(parametros.almacen);
  const periodo = periodoKardex(parametros.desde, parametros.hasta);

  const [almacenes, busqueda, elegido, kardex] = await Promise.all([
    client.rpc("almacenes_stock_erp"),
    q ? client.rpc("buscar_stock_erp", { p_termino: q }) : null,
    producto ? client.rpc("buscar_stock_erp", { p_termino: producto }) : null,
    producto && almacen && periodo.valido
      ? client.rpc("kardex_valorizado_erp", {
          p_producto: producto,
          p_almacen: almacen,
          p_desde: periodo.desde,
          p_hasta: periodo.hasta,
        })
      : null,
  ]);
  const ids = (almacenes.data ?? []) as { id: string }[];
  const opciones = ((busqueda?.data ?? []) as Stock[]).slice(0, 60);
  const repuesto = ((elegido?.data ?? []) as Stock[]).find(
    (fila) => fila.producto_id === producto,
  );
  const filas = kardex && !kardex.error ? leerKardex(kardex.data) : null;
  const filtro = new URLSearchParams({
    producto,
    almacen,
    desde: periodo.desde,
    hasta: periodo.hasta,
  });
  const elegir = (fila: Stock) =>
    `/sistema/inventario/kardex/valorizado?${new URLSearchParams({
      producto: fila.producto_id,
      almacen: fila.almacen,
      desde: periodo.desde,
      hasta: periodo.hasta,
    })}`;

  return (
    <>
      <Link className="underline" href="/sistema/inventario/kardex">
        Volver al kardex
      </Link>
      <h1>Kardex valorizado</h1>
      <p className="erp-muted">
        Promedio ponderado móvil: cada entrada recalcula el costo promedio y
        cada salida sale al promedio vigente.
      </p>
      <section className="erp-panel erp-card">
        <h2>Buscar repuesto</h2>
        <form
          className="erp-form erp-fields"
          action="/sistema/inventario/kardex/valorizado"
        >
          <label>
            Repuesto, código o marca{" "}
            <input name="q" type="search" maxLength={80} defaultValue={q} />
          </label>
          <input type="hidden" name="desde" value={periodo.desde} />
          <input type="hidden" name="hasta" value={periodo.hasta} />
          <button className="btn btn-outline">Buscar</button>
        </form>
        {busqueda?.error && (
          <p className="erp-notice" role="alert">
            No se pudo buscar el repuesto.
          </p>
        )}
        {q && !busqueda?.error && (
          <div className="erp-table-wrap mt-4">
            {opciones.length ? (
              <table className="erp-table">
                <thead>
                  <tr>
                    <th scope="col">Repuesto</th>
                    <th scope="col">Almacén</th>
                    <th scope="col">Saldo</th>
                    <th scope="col">Kardex</th>
                  </tr>
                </thead>
                <tbody>
                  {opciones.map((fila) => (
                    <tr key={`${fila.producto_id}|${fila.almacen}`}>
                      <td>
                        {fila.nombre}
                        <br />
                        <span className="erp-muted">{fila.producto_id}</span>
                      </td>
                      <td>{etiquetaAlmacen(fila.almacen)}</td>
                      <td>
                        {cantidad.format(fila.existencia)} {fila.unidad}
                      </td>
                      <td>
                        <Link className="underline" href={elegir(fila)}>
                          Ver kardex
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p>Sin repuestos para esta búsqueda.</p>
            )}
          </div>
        )}
      </section>

      <section className="erp-panel erp-card">
        <h2>
          {repuesto
            ? `${repuesto.nombre} · ${etiquetaAlmacen(almacen)}`
            : "Repuesto, almacén y periodo"}
        </h2>
        <form
          className="erp-form erp-fields"
          action="/sistema/inventario/kardex/valorizado"
        >
          <input type="hidden" name="producto" value={producto} />
          <label>
            Almacén{" "}
            <select name="almacen" defaultValue={almacen} required>
              <option value="">Elige un almacén</option>
              {ids.map(({ id }) => (
                <option key={id} value={id}>
                  {etiquetaAlmacen(id)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Desde{" "}
            <input
              name="desde"
              type="date"
              defaultValue={periodo.desde}
              required
            />
          </label>
          <label>
            Hasta{" "}
            <input
              name="hasta"
              type="date"
              defaultValue={periodo.hasta}
              required
            />
          </label>
          <button className="btn" disabled={!producto}>
            Consultar
          </button>
        </form>
        {!producto && (
          <p className="erp-muted mt-3">
            Busca un repuesto y elige «Ver kardex» para consultar sus
            movimientos.
          </p>
        )}
        {!periodo.valido && (
          <p className="erp-notice mt-3" role="alert">
            Revisa el periodo: la fecha inicial debe ser anterior o igual a la
            final y el rango no puede superar diez años.
          </p>
        )}
        {kardex?.error && (
          <p className="erp-notice mt-3" role="alert">
            {kardex.error.code === "22023"
              ? kardex.error.message
              : "No se pudo consultar el kardex valorizado."}
          </p>
        )}
        {filas && (
          <>
            <p className="mt-3">
              <a
                className="btn btn-outline"
                href={`/sistema/inventario/kardex/valorizado/excel?${filtro}`}
              >
                Exportar a Excel
              </a>
            </p>
            <div className="erp-table-wrap mt-4">
              <table className="erp-table">
                <thead>
                  <tr>
                    <th scope="col">Fecha</th>
                    <th scope="col">Tipo</th>
                    <th scope="col">Documento</th>
                    <th scope="col">Entrada</th>
                    <th scope="col">Salida</th>
                    <th scope="col">Costo unitario</th>
                    <th scope="col">Saldo</th>
                    <th scope="col">Costo promedio</th>
                    <th scope="col">Saldo valorizado (S/)</th>
                  </tr>
                </thead>
                <tbody>
                  {filas.map((fila) =>
                    fila.fila === "movimiento" ? (
                      <tr key={fila.orden}>
                        <td>{fechaKardex(fila.fecha)}</td>
                        <td>{nombreTipoSunat(fila.tipo_sunat)}</td>
                        <td>{fila.documento}</td>
                        <td>
                          {fila.entrada === null
                            ? ""
                            : cantidad.format(fila.entrada)}
                        </td>
                        <td>
                          {fila.salida === null
                            ? ""
                            : cantidad.format(fila.salida)}
                        </td>
                        <td>
                          {fila.costo_unitario === null
                            ? ""
                            : costo.format(fila.costo_unitario)}
                        </td>
                        <td>{cantidad.format(fila.saldo_cantidad)}</td>
                        <td>{costo.format(fila.costo_promedio)}</td>
                        <td>{soles.format(fila.saldo_valor)}</td>
                      </tr>
                    ) : (
                      <tr key={fila.orden} className="font-semibold">
                        <td>
                          {diaKardex(
                            fila.fila === "inicial"
                              ? periodo.desde
                              : periodo.hasta,
                          )}
                        </td>
                        <td colSpan={5}>
                          {fila.fila === "inicial"
                            ? "Saldo inicial del periodo"
                            : "Saldo final del periodo"}
                        </td>
                        <td>{cantidad.format(fila.saldo_cantidad)}</td>
                        <td>{costo.format(fila.costo_promedio)}</td>
                        <td>{soles.format(fila.saldo_valor)}</td>
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </>
  );
}
