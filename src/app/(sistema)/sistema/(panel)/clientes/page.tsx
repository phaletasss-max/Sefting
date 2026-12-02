import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";

export default async function Clients({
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
  const size = 25;
  let query = client
    .from("clientes")
    .select("id,nombre,documento,activo", { count: "exact" })
    .order("nombre")
    .order("id");
  if (q) {
    if (/^\d+$/.test(q)) query = query.eq("documento", q);
    else
      query = query.ilike("nombre", "%" + q.replace(/[\\%_]/g, "\\$&") + "%");
  }
  const result = await query.range((page - 1) * size, page * size - 1);
  const pageUrl = (n: number) =>
    "/sistema/clientes?" + new URLSearchParams({ q, pagina: String(n) });
  return (
    <>
      <p className="erp-label">OPERACIÓN</p>
      <h1>Clientes</h1>
      <p>Consulta propietarios y sus vehículos registrados.</p>
      <section className="erp-panel erp-card">
        <form action="/sistema/clientes" className="erp-form erp-fields">
          <label>
            Nombre o documento
            <input name="q" type="search" maxLength={80} defaultValue={q} />
          </label>
          <button className="btn">Buscar</button>
        </form>
        {result.error ? (
          <p className="erp-notice mt-3" role="alert">
            No se pudo consultar a los clientes.
          </p>
        ) : result.data.length ? (
          <div className="erp-table-wrap mt-4">
            <table className="erp-table">
              <thead>
                <tr>
                  <th scope="col">Propietario</th>
                  <th scope="col">Documento</th>
                  <th scope="col">Estado</th>
                  <th scope="col">Vehículos</th>
                </tr>
              </thead>
              <tbody>
                {result.data.map((row) => (
                  <tr key={row.id}>
                    <td>{row.nombre}</td>
                    <td>{row.documento ?? "Sin documento"}</td>
                    <td>{row.activo ? "Activo" : "Inactivo"}</td>
                    <td>
                      <Link
                        className="underline"
                        href={"/sistema/taller?cliente=" + row.id}
                      >
                        Ver vehículos
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-3">Sin resultados.</p>
        )}
        <nav
          aria-label="Páginas de clientes"
          className="flex flex-wrap gap-3 mt-4"
        >
          {page > 1 && (
            <Link href={pageUrl(page - 1)} className="btn btn-outline">
              Anterior
            </Link>
          )}
          {page * size < (result.count ?? 0) && page < 1000 && (
            <Link href={pageUrl(page + 1)} className="btn btn-outline">
              Siguiente
            </Link>
          )}
        </nav>
      </section>
      {profile.rol !== "caja" && (
        <Link
          href="/sistema/taller#registro-vehiculo"
          className="btn btn-outline mt-4"
        >
          Registrar propietario y vehículo
        </Link>
      )}
    </>
  );
}
