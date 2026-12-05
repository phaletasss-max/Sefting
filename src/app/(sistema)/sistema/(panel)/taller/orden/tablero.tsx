import Link from "next/link";
import { z } from "zod";
import type { requireAccess } from "@/lib/sistema/auth";
import { dateTime } from "@/lib/sistema/taller";
import { diasTaller } from "@/lib/sistema/seguimiento-taller";
import { estadosOrden, etiquetasOrden } from "@/lib/sistema/orden-trabajo";

type Client = Awaited<ReturnType<typeof requireAccess>>["client"];

const fila = z.object({
  visita_id: z.string(),
  orden_id: z.string(),
  codigo: z.string(),
  placa: z.string(),
  estado: z.string(),
  estado_visita: z.string(),
  ingreso: z.string(),
  salida: z.string().nullable(),
  estado_desde: z.string(),
});
export const datosTablero = z.object({
  total_abiertas: z.number(),
  total_entregadas: z.number(),
  abiertas: z.array(fila),
  entregadas: z.array(fila),
});
export type FilaTablero = z.infer<typeof fila>;

function textoDias(dias: number | null) {
  if (dias === null) return "Días no verificables";
  return dias === 1 ? "1 día" : dias + " días";
}

/** Tablero del taller: una columna por estado de la orden de trabajo. */
export async function TableroTaller({ client }: { client: Client }) {
  const { data, error } = await client.rpc("tablero_taller_erp");
  const tablero = datosTablero.safeParse(data);
  const ahora = new Date().toISOString();
  return (
    <section id="tablero" className="erp-panel erp-card">
      <h2>Tablero del taller</h2>
      <p className="erp-muted">
        Órdenes abiertas, primero las más antiguas. Entregadas y canceladas:
        últimas 20. Días calendario en Lima desde el ingreso.
      </p>
      {error || !tablero.success ? (
        <p role="alert" className="erp-notice">
          No se pudo consultar el tablero. Actualiza antes de tomar decisiones.
        </p>
      ) : (
        <>
          <p>
            {tablero.data.total_abiertas} abiertas ·{" "}
            {tablero.data.total_entregadas} con salida en el historial
          </p>
          {tablero.data.total_abiertas > tablero.data.abiertas.length && (
            <p className="erp-notice">
              Se muestran las primeras {tablero.data.abiertas.length} órdenes
              abiertas; el total incluye las restantes.
            </p>
          )}
          <div className="erp-kanban">
            {estadosOrden.map((estado) => {
              const filas = [
                ...tablero.data.abiertas,
                ...tablero.data.entregadas,
              ].filter((item) => item.estado === estado);
              return (
                <section className="erp-kanban-column" key={estado}>
                  <h3>
                    {etiquetasOrden[estado]} ({filas.length})
                  </h3>
                  <ul>
                    {filas.map((item) => (
                      <li key={item.visita_id}>
                        <Link
                          className="underline"
                          href={"/sistema/taller/visita/" + item.visita_id}
                        >
                          {item.codigo} · {item.placa}
                        </Link>
                        <p className="erp-muted text-xs">
                          {dateTime.format(new Date(item.ingreso))} ·{" "}
                          {textoDias(
                            diasTaller(item.ingreso, item.salida ?? ahora),
                          )}
                        </p>
                        {item.estado === "terminado" && !item.salida && (
                          <p className="text-sm font-medium">
                            Pendiente de entrega
                          </p>
                        )}
                        {item.estado === "cancelado" && !item.salida && (
                          <p className="text-sm font-medium">
                            Pendiente de salida
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
