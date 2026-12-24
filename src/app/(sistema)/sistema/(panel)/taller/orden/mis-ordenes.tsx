import type { requireAccess } from "@/lib/sistema/auth";
import {
  esEstadoOrden,
  etiquetasOrden,
  transicionesOrden,
} from "@/lib/sistema/orden-trabajo";
import { AgregarNotaOrden, CambiarEstadoOrden } from "./formularios";
import { MisTareas } from "./mis-tareas";
import { FotoAvance } from "./foto-avance";
import { PiezasRetiradas } from "./piezas";

type Acceso = Awaited<ReturnType<typeof requireAccess>>;

const cerradas = ["terminado", "entregado", "cancelado"];

/** Vista del mecánico: sus órdenes, primero las abiertas, con los cambios de estado que le tocan. */
export async function MisOrdenes({
  client,
  profile,
  error: errorPagina,
}: {
  client: Acceso["client"];
  profile: Acceso["profile"];
  error?: boolean;
}) {
  const consulta = () =>
    client
      .from("ordenes_trabajo")
      .select(
        "id,codigo,visita_id,vehiculo_id,placa,estado,descripcion,motivo_ingreso",
      )
      .order("creada", { ascending: false });
  // Las abiertas se piden aparte: una antigua no debe quedar fuera por las ya cerradas.
  const lista = `(${cerradas.join(",")})`;
  const [abiertas, recientes] = await Promise.all([
    consulta().not("estado", "in", lista),
    consulta().in("estado", cerradas).limit(30),
  ]);
  const error = abiertas.error || recientes.error;
  const ordenes = [...(abiertas.data ?? []), ...(recientes.data ?? [])];
  return (
    <>
      <h1>Mis órdenes de trabajo</h1>
      {(errorPagina || error) && (
        <p role="alert" className="erp-notice">
          No se pudo completar la operación.
        </p>
      )}
      <MisTareas client={client} usuario={profile.id} />
      {!ordenes.length && <p>No tienes órdenes asignadas.</p>}
      {ordenes.map((order) => (
        <article className="erp-panel erp-card" key={order.id}>
          <h2>
            {order.codigo} · {order.placa}
          </h2>
          <p>
            <strong>
              {esEstadoOrden(order.estado)
                ? etiquetasOrden[order.estado]
                : order.estado}
            </strong>
          </p>
          {order.motivo_ingreso && (
            <p className="erp-muted text-sm">
              Motivo de ingreso: {order.motivo_ingreso}
            </p>
          )}
          <p className="whitespace-pre-line">{order.descripcion}</p>
          <a
            className="underline"
            href={"/sistema/documento/orden/" + order.visita_id}
          >
            Descargar orden PDF
          </a>
          <CambiarEstadoOrden
            visita={order.visita_id}
            orden={order.id}
            transiciones={transicionesOrden(order.estado, profile.rol, {
              // La lectura ya filtra a las órdenes en las que está asignado.
              asignado: true,
              enProceso: !!order.descripcion,
            })}
          />
          {!cerradas.includes(order.estado) && (
            <FotoAvance
              orden={order.id}
              vehiculo={order.vehiculo_id}
              usuario={profile.id}
              placa={order.placa}
            />
          )}
          {!cerradas.includes(order.estado) && (
            <AgregarNotaOrden
              visita={order.visita_id}
              orden={order.id}
              usuario={profile.id}
              placa={order.placa}
            />
          )}
          <PiezasRetiradas
            client={client}
            profile={profile}
            visita={order.visita_id}
            orden={order.id}
            abierta={!cerradas.includes(order.estado)}
          />
        </article>
      ))}
    </>
  );
}
