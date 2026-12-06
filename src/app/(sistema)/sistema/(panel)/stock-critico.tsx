import Link from "next/link";
import type { requireAccess } from "@/lib/sistema/auth";
import { leerStockCritico } from "@/lib/sistema/stock-critico";

const cantidad = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 4 });

/** Tarjeta del dashboard con los repuestos bajo el stock mínimo (PT-02.4). */
export async function StockCritico({
  client,
}: {
  client: Awaited<ReturnType<typeof requireAccess>>["client"];
}) {
  const { data, error } = await client.rpc("stock_critico_erp");
  const filas = error ? null : leerStockCritico(data);
  if (!filas) return null;
  return (
    <section className="erp-panel erp-card">
      <h2>Stock bajo el mínimo</h2>
      {filas.length ? (
        <>
          <p className="erp-muted">
            {filas.length === 1
              ? "1 repuesto está"
              : `${filas.length} repuestos están`}{" "}
            en su stock mínimo o por debajo.
          </p>
          <ul className="mt-3 space-y-1">
            {filas.slice(0, 5).map((fila) => (
              <li key={fila.producto_id}>
                <strong>{fila.nombre}</strong>: hay{" "}
                {cantidad.format(fila.disponible)} {fila.unidad}, mínimo{" "}
                {cantidad.format(fila.stock_minimo)}
                {fila.sugerido > 0 &&
                  ` · comprar ${cantidad.format(fila.sugerido)}`}
              </li>
            ))}
          </ul>
          <Link
            className="btn btn-outline mt-3"
            href="/sistema/inventario?bajo=1"
          >
            Ver todos
          </Link>
        </>
      ) : (
        <p className="erp-muted">Ningún repuesto está bajo su mínimo.</p>
      )}
    </section>
  );
}
