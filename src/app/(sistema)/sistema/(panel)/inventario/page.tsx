import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { TablaColumnas } from "@/components/sistema/tabla-columnas";
import { leerStockCritico } from "@/lib/sistema/stock-critico";

const quantity = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 4 });
type Stock = {
  producto_id: string;
  nombre: string;
  categoria: string;
  marca: string;
  unidad: string;
  fisico: number;
  reservado: number;
  disponible: number;
};
export default async function Inventory({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; pagina?: string; bajo?: string }>;
}) {
  const { client, profile } = await requireAccess();
  if (profile.rol === "mecanico") notFound();
  const params = await searchParams;
  const q = z.string().trim().max(80).catch("").parse(params.q);
  const page = z.coerce
    .number()
    .int()
    .min(1)
    .max(1000)
    .catch(1)
    .parse(params.pagina);
  const bajo = params.bajo === "1";
  const critico = bajo ? await client.rpc("stock_critico_erp") : null;
  const filasCriticas = critico?.error ? null : leerStockCritico(critico?.data);
  const result = await client.rpc("existencias_disponibles_erp", {
    p_termino: q,
    p_pagina: page,
  });
  const rows = (result.data ?? []) as Stock[];
  const pageUrl = (n: number) =>
    "/sistema/inventario?" + new URLSearchParams({ q, pagina: String(n) });
  return (
    <>
      <header className="erp-section-header">
        <div>
          <p className="erp-label">LOGÍSTICA Y STOCK</p>
          <h1>Existencias del taller</h1>
          <p>
            Consulta el saldo físico de repuestos e insumos sumado entre los
            almacenes (sin lo que está en tránsito), lo reservado por
            cotizaciones aprobadas y órdenes de trabajo, y lo disponible para
            vender o usar (físico − reservado).
          </p>
        </div>
      </header>
      <nav className="erp-barra" aria-label="Opciones de inventario">
        <Link className="btn btn-outline" href="/sistema/inventario/kardex">
          Ver Kardex y stock por almacén
        </Link>{" "}
        <Link
          className="btn btn-outline"
          href={bajo ? "/sistema/inventario" : "/sistema/inventario?bajo=1"}
        >
          {bajo ? "Ver todas las existencias" : "Bajo mínimo"}
        </Link>{" "}
        <Link
          className="btn btn-outline"
          href="/sistema/inventario/transferencias"
        >
          Transferencias
        </Link>{" "}
        <Link className="btn btn-outline" href="/sistema/inventario/conteos">
          Conteo físico
        </Link>{" "}
        {profile.rol === "admin" && (
          <Link
            className="btn btn-outline"
            href="/sistema/inventario/almacenes"
          >
            Almacenes
          </Link>
        )}{" "}
        {profile.rol === "admin" && (
          <Link
            className="btn btn-outline"
            href="/sistema/inventario/valorizado"
          >
            Inventario valorizado
          </Link>
        )}
      </nav>
      {bajo && (
        <section className="erp-panel erp-card">
          <h2>Repuestos bajo el stock mínimo</h2>
          {!filasCriticas ? (
            <p className="erp-notice" role="alert">
              No se pudo consultar el stock mínimo.
            </p>
          ) : filasCriticas.length ? (
            <>
              {profile.rol === "admin" &&
                filasCriticas.some((fila) => fila.sugerido > 0) && (
                  <Link
                    className="btn"
                    href="/sistema/compras?sugeridas=1#nueva-orden"
                  >
                    Crear orden de compra con las sugerencias
                  </Link>
                )}
              <div className="erp-table-wrap mt-4">
                <table className="erp-table">
                  <thead>
                    <tr>
                      <th scope="col">Repuesto</th>
                      <th scope="col">Ubicación</th>
                      <th scope="col">Disponible</th>
                      <th scope="col">Mínimo</th>
                      <th scope="col">Máximo</th>
                      <th scope="col">Comprar</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filasCriticas.map((fila) => (
                      <tr key={fila.producto_id}>
                        <td>
                          {fila.nombre}
                          <br />
                          <span className="erp-muted">{fila.producto_id}</span>
                        </td>
                        <td>{fila.ubicacion ?? "—"}</td>
                        <td>
                          {quantity.format(fila.disponible)} {fila.unidad}
                        </td>
                        <td>{quantity.format(fila.stock_minimo)}</td>
                        <td>
                          {fila.stock_maximo === null
                            ? "—"
                            : quantity.format(fila.stock_maximo)}
                        </td>
                        <td>{quantity.format(fila.sugerido)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <p>Ningún repuesto está bajo su stock mínimo.</p>
          )}
        </section>
      )}
      <section className="erp-panel erp-card">
        <form className="erp-form erp-fields" action="/sistema/inventario">
          <label>
            Repuesto o marca
            <input name="q" type="search" maxLength={80} defaultValue={q} />
          </label>
          <button className="btn">Buscar</button>
          <a
            className="btn btn-outline"
            href={"/sistema/inventario/exportar?" + new URLSearchParams({ q })}
          >
            Exportar a Excel
          </a>
        </form>
        {result.error ? (
          <p className="erp-notice mt-3" role="alert">
            No se pudo consultar el inventario.
          </p>
        ) : rows.length ? (
          <TablaColumnas
            id="existencias"
            columnas={[
              "Repuesto o insumo",
              "Categoría",
              "Marca",
              "Físico",
              "Reservado",
              "Disponible",
            ]}
          >
            <div className="erp-table-wrap mt-4">
              <table className="erp-table">
                <thead>
                  <tr>
                    <th scope="col">Repuesto o insumo</th>
                    <th scope="col">Categoría</th>
                    <th scope="col">Marca</th>
                    <th scope="col">Físico</th>
                    <th scope="col">Reservado</th>
                    <th scope="col">Disponible</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 25).map((row) => (
                    <tr key={row.producto_id}>
                      <td>
                        {row.nombre}
                        <br />
                        <span className="erp-muted">{row.producto_id}</span>
                      </td>
                      <td>{row.categoria}</td>
                      <td>{row.marca}</td>
                      <td>
                        {quantity.format(Number(row.fisico))} {row.unidad}
                      </td>
                      <td>
                        {Number(row.reservado) > 0
                          ? quantity.format(Number(row.reservado))
                          : "—"}
                      </td>
                      <td>
                        <strong>
                          {quantity.format(Number(row.disponible))}
                        </strong>{" "}
                        {row.unidad}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </TablaColumnas>
        ) : (
          <p className="mt-3">
            {q ? "Sin coincidencias." : "Aún no hay existencias en esta base."}
          </p>
        )}
        <nav
          aria-label="Páginas de inventario"
          className="mt-4 flex flex-wrap gap-3"
        >
          {page > 1 && (
            <Link className="btn btn-outline" href={pageUrl(page - 1)}>
              Anterior
            </Link>
          )}
          {rows.length > 25 && page < 1000 && (
            <Link className="btn btn-outline" href={pageUrl(page + 1)}>
              Siguiente
            </Link>
          )}
        </nav>
      </section>
    </>
  );
}
