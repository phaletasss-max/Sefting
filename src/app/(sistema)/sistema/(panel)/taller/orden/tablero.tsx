import Link from "next/link";
import { z } from "zod";
import type { requireAccess } from "@/lib/sistema/auth";
import { dateTime } from "@/lib/sistema/taller";
import { diasTaller } from "@/lib/sistema/seguimiento-taller";
import { estadosOrden, etiquetasOrden } from "@/lib/sistema/orden-trabajo";
import { DiasGracia } from "./formularios";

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
  bahia_id: z.string().nullable(),
  bahia: z.string().nullable(),
  fecha_prometida: z.string().nullable(),
  vencida: z.boolean().nullable(),
  mecanicos: z.array(z.string()),
  dias_taller: z.number().nullable(),
  dias_sin_recoger: z.number().nullable(),
});
const sinRecoger = z.object({
  visita_id: z.string(),
  codigo: z.string(),
  placa: z.string(),
  estado: z.string(),
  cliente: z.string(),
  telefono: z.string().nullable(),
  dias_sin_recoger: z.number(),
  fuera_de_gracia: z.boolean(),
});
const bahia = z.object({
  id: z.string(),
  nombre: z.string(),
  exclusiva: z.boolean(),
  ocupada_por: z
    .array(
      z.object({
        visita_id: z.string(),
        codigo: z.string(),
        placa: z.string(),
      }),
    )
    .nullable(),
});
export const datosTablero = z.object({
  total_abiertas: z.number(),
  total_entregadas: z.number(),
  dias_gracia: z.number(),
  sin_recoger: z.array(sinRecoger),
  bahias: z.array(bahia),
  abiertas: z.array(fila),
  entregadas: z.array(fila),
});
export type FilaTablero = z.infer<typeof fila>;

function textoDias(dias: number | null) {
  if (dias === null) return "Días no verificables";
  return dias === 1 ? "1 día" : dias + " días";
}

/** Tablero del taller: una columna por estado de la orden de trabajo. */
export async function TableroTaller({
  client,
  bahia: filtro,
  admin = false,
}: {
  client: Client;
  bahia?: string;
  admin?: boolean;
}) {
  const { data, error } = await client.rpc("tablero_taller_erp");
  const tablero = datosTablero.safeParse(data);
  const ahora = new Date().toISOString();
  const filtrada = tablero.success
    ? tablero.data.bahias.find((b) => b.id === filtro)
    : undefined;
  const vencidas = tablero.success
    ? tablero.data.abiertas.filter((f) => f.vencida)
    : [];
  const atrasados = tablero.success
    ? tablero.data.sin_recoger.filter((f) => f.fuera_de_gracia)
    : [];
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
          {vencidas.length > 0 && (
            <div className="erp-notice" role="alert">
              <strong>
                {vencidas.length === 1
                  ? "1 orden pasó su fecha prometida:"
                  : `${vencidas.length} órdenes pasaron su fecha prometida:`}
              </strong>{" "}
              {vencidas.map((f, i) => (
                <span key={f.visita_id}>
                  {i > 0 && ", "}
                  <Link
                    className="underline"
                    href={"/sistema/taller/visita/" + f.visita_id}
                  >
                    {f.codigo} · {f.placa}
                  </Link>
                </span>
              ))}
            </div>
          )}
          {atrasados.length > 0 && (
            <div className="erp-notice mt-2" role="alert">
              <strong>
                Vehículos sin recoger después de {tablero.data.dias_gracia}{" "}
                {tablero.data.dias_gracia === 1 ? "día" : "días"} de gracia:
              </strong>
              <ul>
                {atrasados.map((f) => (
                  <li key={f.visita_id}>
                    <Link
                      className="underline"
                      href={"/sistema/taller/visita/" + f.visita_id}
                    >
                      {f.codigo} · {f.placa}
                    </Link>{" "}
                    · {f.cliente}
                    {f.telefono && <> ({f.telefono})</>} ·{" "}
                    {textoDias(f.dias_sin_recoger)} desde que{" "}
                    {f.estado === "cancelado" ? "se canceló" : "terminó"}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {admin && (
            <div className="erp-acciones-desplegables mt-2">
              <DiasGracia dias={tablero.data.dias_gracia} />
              <Link className="btn btn-outline" href="/sistema/taller/calidad">
                Puntos del control de calidad
              </Link>
              <Link className="btn btn-outline" href="/sistema/taller/tiempos">
                Tiempos estándar
              </Link>
              <Link
                className="btn btn-outline"
                href="/sistema/taller/productividad"
              >
                Productividad
              </Link>
            </div>
          )}
          <h3 className="mt-3 font-semibold">Bahías</h3>
          <ul className="erp-acciones-desplegables mt-2">
            {tablero.data.bahias.map((b) => (
              <li key={b.id}>
                <Link
                  className={b.id === filtro ? "btn" : "btn btn-outline"}
                  href={"/sistema/taller?bahia=" + b.id + "#tablero"}
                >
                  {b.nombre}:{" "}
                  {b.ocupada_por?.length
                    ? b.ocupada_por
                        .map((o) => o.codigo + " " + o.placa)
                        .join(", ")
                    : "libre"}
                </Link>
              </li>
            ))}
            {filtrada && (
              <li>
                <Link
                  className="btn btn-outline"
                  href="/sistema/taller#tablero"
                >
                  Ver todas
                </Link>
              </li>
            )}
          </ul>
          {filtrada && (
            <p className="mt-2">Filtrado por bahía: {filtrada.nombre}</p>
          )}
          <div className="erp-kanban mt-3">
            {estadosOrden.map((estado) => {
              const filas = [
                ...tablero.data.abiertas,
                ...(filtrada ? [] : tablero.data.entregadas),
              ].filter(
                (item) =>
                  item.estado === estado &&
                  (!filtrada || item.bahia_id === filtrada.id),
              );
              return (
                <section className="erp-kanban-column" key={estado}>
                  <h3>
                    {etiquetasOrden[estado]} <span>{filas.length}</span>
                  </h3>
                  <ul>
                    {filas.map((item) => (
                      <li key={item.visita_id}>
                        <Link
                          className="underline"
                          href={"/sistema/taller/visita/" + item.visita_id}
                        >
                          <span className="erp-placa">{item.placa}</span>
                        </Link>{" "}
                        <span className="erp-muted text-xs">{item.codigo}</span>
                        <p className="erp-muted text-xs">
                          {dateTime.format(new Date(item.ingreso))} ·{" "}
                          {textoDias(
                            item.dias_taller ??
                              diasTaller(item.ingreso, item.salida ?? ahora),
                          )}{" "}
                          en taller
                        </p>
                        {(item.bahia || item.mecanicos.length > 0) && (
                          <p className="text-xs">
                            {[item.bahia, item.mecanicos.join(", ")]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        )}
                        {item.fecha_prometida && !item.salida && (
                          <p
                            className={
                              item.vencida
                                ? "text-xs font-semibold erp-notice"
                                : "text-xs"
                            }
                          >
                            {item.vencida ? "Vencida: " : "Prometida: "}
                            {dateTime.format(new Date(item.fecha_prometida))}
                          </p>
                        )}
                        {item.estado === "terminado" && !item.salida && (
                          <p className="text-sm font-medium">
                            Pendiente de entrega
                            {item.dias_sin_recoger !== null &&
                              ` · ${textoDias(item.dias_sin_recoger)} sin recoger`}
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
