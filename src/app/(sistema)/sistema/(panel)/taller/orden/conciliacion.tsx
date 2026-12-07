import Link from "next/link";
import type { requireAccess } from "@/lib/sistema/auth";
import { conciliarOrden } from "@/lib/sistema/conciliacion-orden";
import { cantidadStock } from "@/lib/sistema/reservas";
type Acceso = Awaited<ReturnType<typeof requireAccess>>;
const etiquetas = {
  coincide: "Coincide en cantidad",
  faltante: "Menor consumo registrado",
  exceso: "Mayor consumo registrado",
  sin_coincidencia: "Sin coincidencia en cotización",
};
export async function ConciliacionOrden({
  client,
  profile,
  orden,
  cotizacion,
  aprobadaId,
}: {
  client: Acceso["client"];
  profile: Acceso["profile"];
  orden: string;
  cotizacion: unknown;
  aprobadaId: string;
}) {
  if (!["admin", "vendedor", "caja"].includes(profile.rol)) return null;
  const q = await client.rpc("repuestos_ot_erp", { p_orden: orden });
  const datos = q.error ? null : conciliarOrden(cotizacion, q.data, aprobadaId);
  return (
    <section className="erp-panel erp-card">
      <h2>Conciliación comercial de la orden</h2>
      <p className="erp-muted">
        Comparación de la cotización aprobada con el consumo neto de almacén,
        por identificador y unidad exactos. No certifica entrega, ejecución,
        autorización adicional ni determina el cobro.
      </p>
      <Link className="underline" href={"/sistema/cotizaciones/" + aprobadaId}>
        Consultar cotización aprobada
      </Link>
      {!datos ? (
        <p role="alert" className="erp-notice">
          No fue posible conciliar los registros. Revisa la cotización y los
          movimientos de la orden.
        </p>
      ) : (
        <>
          <p role="status">
            {datos.diferencias} diferencias de cantidad para revisar.
          </p>
          {datos.filas.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="erp-table">
                <thead>
                  <tr>
                    <th>Repuesto / unidad</th>
                    <th>Autorizado</th>
                    <th>Consumo neto</th>
                    <th>Diferencia</th>
                    <th>Resultado</th>
                  </tr>
                </thead>
                <tbody>
                  {datos.filas.map((f) => (
                    <tr key={JSON.stringify([f.producto, f.unidad])}>
                      <td>
                        {f.nombre}
                        <br />
                        <span className="erp-muted">
                          {f.producto} · {f.unidad}
                        </span>
                      </td>
                      <td>{cantidadStock.format(f.autorizado)}</td>
                      <td>{cantidadStock.format(f.consumido)}</td>
                      <td>{cantidadStock.format(f.diferencia)}</td>
                      <td>{etiquetas[f.estado]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="erp-muted">
              Sin repuestos de catálogo ni consumos registrados.
            </p>
          )}
          {datos.sinVinculo.length > 0 && (
            <>
              <h3>Servicios y líneas sin vínculo de inventario</h3>
              <ul className="space-y-1">
                {datos.sinVinculo.map((l) => (
                  <li key={l.id}>
                    {cantidadStock.format(l.cantidad)} {l.unidad} ·{" "}
                    {l.descripcion} · {l.tipo}
                  </li>
                ))}
              </ul>
              <p className="erp-muted">
                Su ejecución requiere confirmación individual. No se infiere a
                partir de tareas con descripciones parecidas.
              </p>
            </>
          )}
          <p className="erp-muted">
            Los consumos adicionales deben revisarse y contar con autorización
            del cliente antes de incluirse en una venta. Esta consulta no cambia
            stock, cotización ni venta.
          </p>
        </>
      )}
    </section>
  );
}
