import { requireAccess } from "@/lib/sistema/auth";

type Diagnostico = {
  stock_cuadra?: boolean;
  valor_cuadra?: boolean;
  movimientos_sin_costo?: number;
  productos_sin_costo?: number;
  productos_sin_costo_muestra?: { id: string; nombre: string }[];
  saldo_inicial?: number;
  inventario_cuadra?: boolean;
};

/** Cuadre del kardex valorizado: stock, valor y costos (PT-01). */
export async function DiagnosticoInventario() {
  const { client } = await requireAccess(true);
  const { data, error } = await client.rpc("diagnostico_inventario_erp");
  const d = (
    !error && data && typeof data === "object" ? data : null
  ) as Diagnostico | null;
  const filas: [string, string, boolean][] = d
    ? [
        [
          "Stock = suma de movimientos",
          d.stock_cuadra ? "Cuadra" : "No cuadra",
          d.stock_cuadra === true,
        ],
        [
          "Valor = suma de costos del kardex",
          d.valor_cuadra ? "Cuadra" : "No cuadra",
          d.valor_cuadra === true,
        ],
        [
          "Movimientos sin costo",
          String(d.movimientos_sin_costo ?? "—"),
          d.movimientos_sin_costo === 0,
        ],
        [
          "Productos con stock y sin costo en el maestro",
          String(d.productos_sin_costo ?? "—"),
          d.productos_sin_costo === 0,
        ],
        ...(d.inventario_cuadra === undefined
          ? []
          : ([
              [
                "Inventario valorizado = kardex",
                d.inventario_cuadra ? "Cuadra" : "No cuadra",
                d.inventario_cuadra,
              ],
            ] as [string, string, boolean][])),
      ]
    : [];
  return (
    <section className="erp-panel erp-card">
      <h2>Kardex valorizado</h2>
      {d ? (
        <>
          <dl className="erp-grid mt-4">
            {filas.map(([etiqueta, valor, ok]) => (
              <div className="erp-panel erp-card" key={etiqueta}>
                <dt>{etiqueta}</dt>
                <dd className="font-semibold">
                  {valor} {ok ? "" : "· Requiere revisión"}
                </dd>
              </div>
            ))}
          </dl>
          {!!d.productos_sin_costo_muestra?.length && (
            <p className="erp-muted mt-3">
              Sin costo:{" "}
              {d.productos_sin_costo_muestra.map((p) => p.nombre).join(", ")}.
              Registra su costo en Repuestos e insumos.
            </p>
          )}
        </>
      ) : (
        <p className="erp-notice" role="alert">
          El diagnóstico del kardex no está disponible. Aplica las migraciones
          del kardex valorizado.
        </p>
      )}
    </section>
  );
}
