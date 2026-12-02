import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";

const quantity = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 4 });
type Stock = {
  nombre: string;
  categoria: string;
  marca: string;
  unidad: string;
  existencia: number;
};
export default async function Inventory({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; pagina?: string }>;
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
  const result = await client.rpc("consultar_existencias_sistema", {
    termino: q,
    pagina: page,
  });
  const rows = (result.data ?? []) as Stock[];
  const pageUrl = (n: number) =>
    "/sistema/inventario?" + new URLSearchParams({ q, pagina: String(n) });
  return (
    <>
      <p className="erp-label">LOGÍSTICA Y STOCK</p>
      <h1>Existencias del taller</h1>
      <Link className="btn btn-outline" href="/sistema/inventario/alertas">Alertas de stock mínimo</Link>
      {profile.rol === "admin" && <nav className="flex flex-wrap gap-2"><Link className="btn" href="/sistema/inventario/ajuste">Registrar ajuste</Link><Link className="btn" href="/sistema/inventario/movimientos">Movimientos</Link><Link className="btn btn-outline" href="/sistema/inventario/kardex">Kardex</Link><Link className="btn btn-outline" href="/sistema/inventario/almacenes">Almacenes</Link><Link className="btn btn-outline" href="/sistema/inventario/valorizacion">Valorización</Link></nav>}
      <p>
        Consulta el saldo físico de repuestos e insumos sumado entre los
        almacenes.
      </p>
      <section className="erp-panel erp-card">
        <form className="erp-form erp-fields" action="/sistema/inventario">
          <label>
            Repuesto o marca
            <input name="q" type="search" maxLength={80} defaultValue={q} />
          </label>
          <button className="btn">Buscar</button>
        </form>
        {result.error ? (
          <p className="erp-notice mt-3" role="alert">
            No se pudo consultar el inventario.
          </p>
        ) : rows.length ? (
          <div className="erp-table-wrap mt-4">
            <table className="erp-table">
              <thead>
                <tr>
                  <th scope="col">Repuesto o insumo</th>
                  <th scope="col">Categoría</th>
                  <th scope="col">Marca</th>
                  <th scope="col">Saldo físico</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 25).map((row, index) => (
                  <tr key={index}>
                    <td>{row.nombre}</td>
                    <td>{row.categoria}</td>
                    <td>{row.marca}</td>
                    <td>
                      {quantity.format(row.existencia)} {row.unidad}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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
