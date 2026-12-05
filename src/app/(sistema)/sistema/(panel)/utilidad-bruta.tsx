import type { requireAccess } from "@/lib/sistema/auth";
import { sol } from "@/lib/sistema/taller";
import { utilidadBruta } from "@/lib/sistema/utilidad";

/** KPI y barras de utilidad bruta por mes (PT-07.2). Solo administración ve costos. */
export async function UtilidadBruta({
  client,
  vista,
  anio,
}: {
  client: Awaited<ReturnType<typeof requireAccess>>["client"];
  vista: "demo" | "ruc";
  anio: number;
}) {
  const { data, error } = await client.rpc("utilidad_bruta_erp", {
    p_vista: vista,
    p_anio: anio,
  });
  const datos = utilidadBruta.safeParse(data);
  if (error || !datos.success) return null;
  const meses = datos.data.meses;
  const actual = meses.at(-1);
  const tope = Math.max(1, ...meses.map((m) => Math.abs(m.utilidad_bruta)));
  const sinCosto = meses.reduce((t, m) => t + m.lineas_sin_costo, 0);
  return (
    <section className="erp-panel erp-card">
      <h2>Utilidad bruta</h2>
      <p className="erp-muted">
        Ventas netas (sin IGV) menos el costo de los repuestos vendidos según el
        kardex. Los servicios sin repuestos aún no tienen costo.
      </p>
      {actual && (
        <dl className="erp-kpis mt-3">
          {[
            ["Ventas netas del mes", sol.format(actual.ventas_netas)],
            ["Costo de ventas", sol.format(actual.costo_ventas)],
            ["Utilidad bruta", sol.format(actual.utilidad_bruta)],
            [
              "Margen bruto",
              actual.margen === null ? "—" : `${actual.margen} %`,
            ],
          ].map(([titulo, valor]) => (
            <div className="erp-panel erp-kpi" key={titulo}>
              <dt>{titulo}</dt>
              <dd className="erp-kpi-valor">{valor}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="erp-table-wrap mt-4">
        <table className="erp-table">
          <thead>
            <tr>
              <th scope="col">Mes</th>
              <th scope="col">Ventas netas</th>
              <th scope="col">Costo</th>
              <th scope="col">Utilidad bruta</th>
            </tr>
          </thead>
          <tbody>
            {meses.map((m) => (
              <tr key={m.mes}>
                <td>{m.mes}</td>
                <td>{sol.format(m.ventas_netas)}</td>
                <td>{sol.format(m.costo_ventas)}</td>
                <td>
                  <span
                    aria-hidden="true"
                    style={{
                      display: "inline-block",
                      height: "0.6rem",
                      marginRight: "0.5rem",
                      borderRadius: "2px",
                      width: `${Math.round((Math.abs(m.utilidad_bruta) / tope) * 80)}px`,
                      background:
                        m.utilidad_bruta < 0
                          ? "var(--erp-diferencia-contra)"
                          : "var(--erp-diferencia-favor)",
                    }}
                  />
                  {sol.format(m.utilidad_bruta)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {sinCosto > 0 && (
        <p className="erp-notice mt-3" role="status">
          {sinCosto} líneas de venta aún no tienen costo: revisa el diagnóstico
          del kardex.
        </p>
      )}
    </section>
  );
}
