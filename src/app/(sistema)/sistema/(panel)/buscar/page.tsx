import Link from "next/link";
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
  const [products, vehicles] =
    query.success && profile.rol !== "mecanico"
      ? await Promise.all([
          client.rpc("buscar_productos_sistema", { termino: query.data }),
          client.rpc("buscar_vehiculos_sistema", { termino: query.data }),
        ])
      : [null, null];
  return (
    <>
      <p className="erp-label">SISTEMA</p>
      <h1>Búsqueda global</h1>
      <p className="erp-muted">
        Busca por placa, propietario, documento o producto.
      </p>
      {(products?.error || vehicles?.error) && (
        <p className="erp-notice" role="alert">
          Ocurrió un error durante la búsqueda.
        </p>
      )}
      <section className="erp-panel erp-card">
        <h2>Vehículos</h2>
        {vehicles?.data?.length ? (
          <ul className="space-y-2">
            {vehicles.data.map(
              (item: { id: string; placa: string; propietario: string }) => (
                <li key={item.id}>
                  <Link
                    className="underline"
                    href={"/sistema/taller/vehiculo/" + item.id}
                  >
                    {item.placa} · {item.propietario}
                  </Link>
                </li>
              ),
            )}
          </ul>
        ) : (
          <p>Sin coincidencias.</p>
        )}
      </section>
      <section className="erp-panel erp-card">
        <h2>Productos</h2>
        {products?.data?.length ? (
          <SearchTable rows={products.data} />
        ) : (
          <p>Sin coincidencias.</p>
        )}
      </section>
    </>
  );
}
