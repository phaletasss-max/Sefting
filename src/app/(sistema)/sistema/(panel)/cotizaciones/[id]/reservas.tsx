import type { requireAccess } from "@/lib/sistema/auth";
import {
  cantidadStock,
  estadosReserva,
  leerReservasCotizacion,
} from "@/lib/sistema/reservas";
import { LiberarReserva } from "./liberar-reserva";

type Acceso = Awaited<ReturnType<typeof requireAccess>>;

/** Repuestos de la cotización: lo pedido, lo reservado, lo consumido y lo que falta (PT-04.1). */
export async function ReservasCotizacion({
  client,
  cotizacion,
  visita,
  gestiona,
}: {
  client: Acceso["client"];
  cotizacion: string;
  visita: string | null;
  gestiona: boolean;
}) {
  const { data, error } = await client.rpc("reservas_cotizacion_erp", {
    p_cotizacion: cotizacion,
  });
  const lineas = error ? null : leerReservasCotizacion(data);
  if (lineas && lineas.length === 0) return null;
  return (
    <section className="erp-panel erp-card">
      <h2>Repuestos reservados</h2>
      <p className="erp-muted text-sm">
        Al aprobar, cada repuesto reserva hasta lo disponible en el almacén con
        más stock. Lo reservado no se vende ni se transfiere; se consume en la
        venta de mostrador o en la orden de trabajo.
      </p>
      {!lineas ? (
        <p className="erp-notice" role="alert">
          No se pudieron consultar las reservas.
        </p>
      ) : (
        <div className="erp-table-wrap">
          <table className="erp-table">
            <thead>
              <tr>
                <th scope="col">Repuesto</th>
                <th scope="col">Pedido</th>
                <th scope="col">Reservado</th>
                <th scope="col">Consumido</th>
                <th scope="col">Falta</th>
                <th scope="col">Detalle</th>
              </tr>
            </thead>
            <tbody>
              {lineas.map((l) => (
                <tr key={l.linea_id}>
                  <th scope="row" className="min-w-48 break-words">
                    {l.descripcion}
                    <br />
                    <span className="erp-muted">{l.producto_id}</span>
                  </th>
                  <td>
                    {cantidadStock.format(l.solicitada)} {l.unidad}
                  </td>
                  <td>{cantidadStock.format(l.reservada)}</td>
                  <td>{cantidadStock.format(l.consumida)}</td>
                  <td>
                    {l.faltante > 0 ? (
                      <strong>{cantidadStock.format(l.faltante)}</strong>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td>
                    {l.reservas.length === 0 && (
                      <span className="erp-muted">Sin reserva</span>
                    )}
                    <ul className="space-y-1">
                      {l.reservas.map((r) => (
                        <li key={r.id}>
                          {cantidadStock.format(r.cantidad)} en{" "}
                          {r.almacen_nombre} · {estadosReserva[r.estado]}
                          {r.motivo && (
                            <span className="erp-muted"> · {r.motivo}</span>
                          )}
                          {gestiona && r.estado === "activa" && (
                            <LiberarReserva
                              reserva={r.id}
                              cotizacion={cotizacion}
                              visita={visita}
                            />
                          )}
                        </li>
                      ))}
                    </ul>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
