import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, Search, UserPlus, UsersRound } from "lucide-react";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { TablaColumnas } from "@/components/sistema/tabla-columnas";
import { Desplegable } from "@/components/sistema/desplegable";
import { aplicarBusqueda, textoCliente } from "@/lib/sistema/busqueda";
import { NuevoCliente } from "./nuevo";

export default async function Clients({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    pagina?: string;
    etiqueta?: string;
    estado?: string;
  }>;
}) {
  const { client, profile } = await requireAccess();
  if (profile.rol === "mecanico") notFound();
  const params = await searchParams;
  const q = z.string().trim().max(80).catch("").parse(params.q);
  // PT-27.1: filtro por etiqueta (frecuente, flota, moroso…).
  const etiqueta = z
    .string()
    .trim()
    .toLowerCase()
    .max(30)
    .catch("")
    .parse(params.etiqueta);
  const estado = z
    .enum(["activos", "inactivos"])
    .or(z.literal(""))
    .catch("")
    .parse(params.estado);
  const page = z.coerce
    .number()
    .int()
    .min(1)
    .max(1000)
    .catch(1)
    .parse(params.pagina);
  const size = 25;
  const canRegister = profile.rol !== "caja";
  let query = aplicarBusqueda(
    client
      .from("clientes_busqueda_erp")
      .select("id,nombre,documento,telefono,placas,activo,etiquetas", {
        count: "exact",
      }),
    textoCliente(q),
  )
    .order("nombre")
    .order("id");
  if (estado) query = query.eq("activo", estado === "activos");
  if (etiqueta) query = query.contains("etiquetas", [etiqueta]);
  const [result, enUso] = await Promise.all([
    query.range((page - 1) * size, page * size - 1),
    client.rpc("etiquetas_clientes"),
  ]);
  const etiquetas = (enUso.data ?? []) as { etiqueta: string }[];
  const pageUrl = (n: number) =>
    "/sistema/clientes?" +
    new URLSearchParams({ q, etiqueta, estado, pagina: String(n) });
  return (
    <>
      <header className="erp-section-header">
        <div>
          <p className="erp-label">OPERACIÓN</p>
          <h1>Clientes</h1>
          <p className="erp-muted">
            Busca, registra y actualiza a las personas y empresas que atiende el
            taller.
          </p>
        </div>
        {canRegister && (
          <Link
            href="/sistema/taller?registro=1#registro-vehiculo"
            className="btn btn-outline"
          >
            <UserPlus size={17} aria-hidden="true" /> Registrar con vehículo
          </Link>
        )}
      </header>
      {canRegister && (
        <div className="mb-4">
          <Desplegable etiqueta="Nuevo cliente" primario panel>
            <NuevoCliente />
          </Desplegable>
        </div>
      )}
      <section className="erp-panel erp-directory">
        <div className="erp-directory-head">
          <div>
            <h2>Directorio</h2>
            {result.count !== null && (
              <p className="erp-muted text-sm">
                {result.count} {result.count === 1 ? "resultado" : "resultados"}
              </p>
            )}
          </div>
          <form action="/sistema/clientes" className="erp-directory-search">
            <label>
              <span className="sr-only">Buscar cliente</span>
              <input
                name="q"
                type="search"
                maxLength={80}
                defaultValue={q}
                placeholder="Nombre, DNI/RUC, celular o placa"
              />
            </label>
            {etiquetas.length > 0 && (
              <label>
                <span className="sr-only">Etiqueta</span>
                <select name="etiqueta" defaultValue={etiqueta}>
                  <option value="">Todas las etiquetas</option>
                  {etiquetas.map((e) => (
                    <option key={e.etiqueta} value={e.etiqueta}>
                      {e.etiqueta}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              <span className="sr-only">Estado</span>
              <select name="estado" defaultValue={estado}>
                <option value="">Activos e inactivos</option>
                <option value="activos">Solo activos</option>
                <option value="inactivos">Solo inactivos</option>
              </select>
            </label>
            <button className="btn btn-outline">
              <Search size={16} aria-hidden="true" /> Buscar
            </button>
            {(q || etiqueta || estado) && (
              <Link className="text-sm underline" href="/sistema/clientes">
                Limpiar
              </Link>
            )}
            <a
              className="text-sm underline"
              href={
                "/sistema/clientes/exportar?" +
                new URLSearchParams({ q, etiqueta, estado })
              }
            >
              Exportar a Excel
            </a>
          </form>
        </div>
        {result.error ? (
          <p className="erp-notice m-4" role="alert">
            No se pudo consultar a los clientes.
          </p>
        ) : result.data.length ? (
          <TablaColumnas
            id="clientes"
            columnas={[
              "Cliente",
              "Documento",
              "Teléfono",
              "Estado",
              "Vehículos",
            ]}
          >
            <div className="erp-table-wrap">
              <table className="erp-table">
                <thead>
                  <tr>
                    <th scope="col">Cliente</th>
                    <th scope="col">Documento</th>
                    <th scope="col">Teléfono</th>
                    <th scope="col">Estado</th>
                    <th scope="col">Vehículos</th>
                  </tr>
                </thead>
                <tbody>
                  {result.data.map((row) => (
                    <tr key={row.id}>
                      <th scope="row" className="font-semibold">
                        <Link
                          className="underline"
                          href={`/sistema/clientes/${row.id}`}
                        >
                          {row.nombre}
                        </Link>
                      </th>
                      <td>
                        {row.documento ?? "Sin documento"}
                        {(row.etiquetas as string[] | null)?.map((e) => (
                          <span key={e} className="erp-etiqueta ml-1">
                            {e}
                          </span>
                        ))}
                      </td>
                      <td>{row.telefono ?? "—"}</td>
                      <td>
                        <span className="erp-status" data-active={row.activo}>
                          {row.activo ? "Activo" : "Inactivo"}
                        </span>
                      </td>
                      <td>
                        <Link
                          className="erp-row-link"
                          href={"/sistema/taller?cliente=" + row.id}
                        >
                          {row.placas || "Sin vehículos"}{" "}
                          <ArrowRight size={15} aria-hidden="true" />
                        </Link>
                        {canRegister && row.activo && (
                          <Link
                            className="erp-row-link ml-3"
                            href={`/sistema/taller?cliente=${row.id}&registro=1#registro-vehiculo`}
                          >
                            Registrar vehículo
                          </Link>
                        )}
                        {canRegister && row.activo && (
                          <Link
                            className="erp-row-link ml-3"
                            href={`/sistema/ventas/mostrador?cliente=${row.id}`}
                          >
                            Nueva venta
                          </Link>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </TablaColumnas>
        ) : (
          <div className="erp-directory-empty">
            <span className="erp-feature-icon">
              <UsersRound size={25} aria-hidden="true" />
            </span>
            <h3>
              {q || etiqueta || estado || page > 1
                ? "No se encontraron clientes"
                : "Aún no hay clientes registrados"}
            </h3>
            <p className="erp-muted">
              {q || etiqueta || estado || page > 1
                ? "Cambia la búsqueda o vuelve a la primera página."
                : "Usa «Nuevo cliente» para registrar al primero."}
            </p>
            {(q || etiqueta || estado || page > 1) && (
              <Link className="btn btn-outline" href="/sistema/clientes">
                Ver todos
              </Link>
            )}
          </div>
        )}
        {(page > 1 || page * size < (result.count ?? 0)) && (
          <nav
            aria-label="Páginas de clientes"
            className="erp-directory-pagination"
          >
            {page > 1 && (
              <Link href={pageUrl(page - 1)} className="btn btn-outline">
                Anterior
              </Link>
            )}
            <span>Página {page}</span>
            {page * size < (result.count ?? 0) && page < 1000 && (
              <Link href={pageUrl(page + 1)} className="btn btn-outline">
                Siguiente
              </Link>
            )}
          </nav>
        )}
      </section>
    </>
  );
}
