import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { SearchTable } from "./table";
export default async function Search({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { client, profile } = await requireAccess();
  const query = z
    .string()
    .trim()
    .min(2)
    .max(80)
    .safeParse((await searchParams).q);
  const result =
    query.success && profile.rol !== "mecanico"
      ? await client.rpc("buscar_productos_sistema", { termino: query.data })
      : null;
  return (
    <>
      <p className="erp-label">CATÁLOGO</p>
      <h1>Buscar productos</h1>
      {result?.error ? (
        <p role="alert" className="erp-notice">
          La búsqueda no está disponible.
        </p>
      ) : (
        <section className="erp-panel erp-card">
          {result?.data?.length ? (
            <SearchTable rows={result.data} />
          ) : (
            <p>
              {query.success
                ? "No se encontraron coincidencias."
                : "Escribe un nombre o una marca en el buscador."}
            </p>
          )}
        </section>
      )}
    </>
  );
}
