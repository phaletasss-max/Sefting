import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Desplegable } from "@/components/sistema/desplegable";
import { TablaColumnas } from "@/components/sistema/tabla-columnas";
import { requireAccess } from "@/lib/sistema/auth";
import { misPermisos } from "@/lib/sistema/acceso-accion";
import { dateTime } from "@/lib/sistema/taller";
import { FormularioAjuste } from "./formulario-ajuste";

const cantidad = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 4 });
const variacion = new Intl.NumberFormat("es-PE", {
  maximumFractionDigits: 4,
  signDisplay: "exceptZero",
});
const tipos: Record<string, string> = {
  compra: "Compra",
  venta: "Venta",
  devolucion: "Devolución",
  ajuste: "Ajuste",
  saldo_inicial: "Saldo inicial",
  transferencia: "Transferencia",
  conteo: "Conteo físico",
  merma: "Merma",
};
const etiquetaAlmacen = (id: string) => (id === "principal" ? "Principal" : id);

export default async function Kardex({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    almacen?: string;
    pagina?: string;
    ajuste?: string;
  }>;
}) {
  const { client, profile } = await requireAccess();
  if (!["admin", "vendedor", "caja", "almacen"].includes(profile.rol))
    notFound();
  const parametros = await searchParams;
  const q = z.string().trim().max(80).catch("").parse(parametros.q);
  const almacen = z.string().max(120).catch("").parse(parametros.almacen);
  const pagina = z.coerce
    .number()
    .int()
    .min(1)
    .max(1000)
    .catch(1)
    .parse(parametros.pagina);
  const ajuste = z.uuid().safeParse(parametros.ajuste);
  const puedeAjustar = (await misPermisos()).has("stock.ajustar");

  const [almacenes, saldos, movimientos] = await Promise.all([
    client.rpc("almacenes_stock_erp"),
    q ? client.rpc("buscar_stock_erp", { p_termino: q }) : null,
    client.rpc("kardex_stock_erp", {
      p_termino: q,
      p_almacen: almacen,
      p_pagina: pagina,
    }),
  ]);
  const ids = (almacenes.data ?? []) as { id: string }[];
  const saldosVisibles = (
    (saldos?.data ?? []) as {
      producto_id: string;
      nombre: string;
      unidad: string;
      almacen: string;
      existencia: number;
    }[]
  ).filter((fila) => !almacen || fila.almacen === almacen);
  const filas = (movimientos.data ?? []) as {
    id: string;
    producto: string;
    unidad: string;
    almacen: string;
    variacion: number;
    tipo: string;
    referencia: string;
    registrado: string;
  }[];
  const paginaUrl = (n: number) =>
    `/sistema/inventario/kardex?${new URLSearchParams({ q, almacen, pagina: String(n) })}#movimientos`;

  return (
    <>
      <Link className="underline" href="/sistema/inventario">
        Volver a existencias
      </Link>
      <h1>Kardex del taller</h1>
      {profile.rol === "admin" && (
        <Link
          className="btn btn-outline"
          href="/sistema/inventario/kardex/valorizado"
        >
          Kardex valorizado por periodo
        </Link>
      )}
      <section className="erp-panel erp-card">
        <form
          className="erp-form erp-fields"
          action="/sistema/inventario/kardex"
        >
          <label>
            Repuesto, código o referencia{" "}
            <input name="q" type="search" maxLength={80} defaultValue={q} />
          </label>
          <label>
            Almacén{" "}
            <select name="almacen" defaultValue={almacen}>
              <option value="">Todos los almacenes</option>
              {ids.map(({ id }) => (
                <option key={id} value={id}>
                  {etiquetaAlmacen(id)}
                </option>
              ))}
            </select>
          </label>
          <button className="btn">Buscar</button>
          <a
            className="btn btn-outline"
            href={
              "/sistema/inventario/kardex/exportar?" +
              new URLSearchParams({ q, almacen })
            }
          >
            Exportar a Excel
          </a>
        </form>
        {almacenes.error && (
          <p className="erp-notice" role="alert">
            No se pudieron consultar los almacenes.
          </p>
        )}
      </section>
      {q && (
        <section className="erp-panel erp-card">
          <h2>Existencias por almacén</h2>
          {puedeAjustar && saldosVisibles.length > 0 && (
            <p className="erp-muted">
              Para ajustar un saldo, ingresa una cantidad positiva para sumar o
              negativa para restar.
            </p>
          )}
          {saldos?.error ? (
            <p role="alert">No se pudo cargar el saldo de este filtro.</p>
          ) : saldosVisibles.length ? (
            <div className="erp-table-wrap mt-4">
              <table className="erp-table">
                <thead>
                  <tr>
                    <th scope="col">Repuesto</th>
                    <th scope="col">Almacén</th>
                    <th scope="col">Saldo</th>
                    {puedeAjustar && <th scope="col">Ajuste</th>}
                  </tr>
                </thead>
                <tbody>
                  {saldosVisibles.map((fila) => (
                    <tr key={JSON.stringify([fila.producto_id, fila.almacen])}>
                      <td>
                        {fila.nombre}
                        <br />
                        <span className="erp-muted">{fila.producto_id}</span>
                      </td>
                      <td>{etiquetaAlmacen(fila.almacen)}</td>
                      <td>
                        {cantidad.format(fila.existencia)} {fila.unidad}
                      </td>
                      {puedeAjustar && (
                        <td>
                          <Desplegable
                            etiqueta="Ajustar saldo"
                            className="erp-desplegable-compacto"
                          >
                            <FormularioAjuste
                              key={ajuste.success ? ajuste.data : "nuevo"}
                              producto={fila.producto_id}
                              almacen={fila.almacen}
                              intento={randomUUID()}
                            />
                          </Desplegable>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>Sin repuestos activos para este filtro.</p>
          )}
        </section>
      )}
      <section id="movimientos" className="erp-panel erp-card">
        <h2>Movimientos registrados</h2>
        {ajuste.success &&
          filas.some(
            (fila) => fila.tipo === "ajuste" && fila.referencia === ajuste.data,
          ) && <p role="status">Ajuste registrado.</p>}
        {movimientos.error ? (
          <p role="alert" className="erp-notice">
            No se pudo consultar el Kardex.
          </p>
        ) : filas.length ? (
          <TablaColumnas
            id="kardex"
            columnas={[
              "Fecha",
              "Repuesto",
              "Almacén",
              "Tipo",
              "Variación",
              "Referencia",
            ]}
          >
            <div className="erp-table-wrap mt-4">
              <table className="erp-table">
                <thead>
                  <tr>
                    <th scope="col">Fecha</th>
                    <th scope="col">Repuesto</th>
                    <th scope="col">Almacén</th>
                    <th scope="col">Tipo</th>
                    <th scope="col">Variación</th>
                    <th scope="col">Referencia</th>
                  </tr>
                </thead>
                <tbody>
                  {filas.slice(0, 25).map((fila) => (
                    <tr key={fila.id}>
                      <td>{dateTime.format(new Date(fila.registrado))}</td>
                      <td>{fila.producto}</td>
                      <td>{etiquetaAlmacen(fila.almacen)}</td>
                      <td>{tipos[fila.tipo]}</td>
                      <td>
                        {variacion.format(fila.variacion)} {fila.unidad}
                      </td>
                      <td>{fila.referencia}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </TablaColumnas>
        ) : (
          <p>Sin movimientos para este filtro.</p>
        )}
        {(pagina > 1 || filas.length > 25) && (
          <nav
            className="mt-4 flex flex-wrap gap-3"
            aria-label="Páginas del Kardex"
          >
            {pagina > 1 && (
              <Link className="btn btn-outline" href={paginaUrl(pagina - 1)}>
                Anterior
              </Link>
            )}
            {filas.length > 25 && pagina < 1000 && (
              <Link className="btn btn-outline" href={paginaUrl(pagina + 1)}>
                Siguiente
              </Link>
            )}
          </nav>
        )}
      </section>
    </>
  );
}
