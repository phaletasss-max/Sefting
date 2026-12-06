import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { requireAccess } from "@/lib/sistema/auth";
import { cantidadStock, estadosReserva } from "@/lib/sistema/reservas";
import { dateTime } from "@/lib/sistema/taller";
import {
  ConsumirRepuesto,
  DevolverConsumo,
  RepuestoAdicional,
} from "./repuestos-formularios";

type Acceso = Awaited<ReturnType<typeof requireAccess>>;

const repuestosOt = z.object({
  reservas: z.array(
    z.object({
      id: z.string(),
      producto_id: z.string(),
      nombre: z.string(),
      unidad: z.string(),
      almacen_nombre: z.string(),
      cantidad: z.coerce.number(),
      consumida: z.coerce.number(),
      pendiente: z.coerce.number(),
      estado: z.enum(["activa", "consumida", "liberada"]),
      motivo: z.string().nullable(),
    }),
  ),
  consumos: z.array(
    z.object({
      id: z.string(),
      producto_id: z.string(),
      nombre: z.string(),
      unidad: z.string(),
      almacen_nombre: z.string(),
      cantidad: z.coerce.number(),
      devuelta: z.coerce.number(),
      nota: z.string().nullable(),
      registrado: z.string(),
      registrado_por: z.string(),
      devoluciones: z.array(
        z.object({ cantidad: z.coerce.number(), motivo: z.string() }),
      ),
    }),
  ),
});

/**
 * Repuestos de la orden (PT-04.2): lo reservado al aprobar la cotización y lo que salió del almacén
 * como consumo (código 10 del kardex, con el número de la orden).
 */
export async function RepuestosOrden({
  client,
  profile,
  visita,
  orden,
  abierta,
  devuelve,
  asignado,
}: {
  client: Acceso["client"];
  profile: Acceso["profile"];
  visita: string;
  orden: string;
  /** La orden admite consumos (vehículo en taller y orden sin cancelar ni entregar). */
  abierta: boolean;
  /** La orden admite devolver lo consumido (no se entregó). */
  devuelve: boolean;
  asignado: boolean;
}) {
  const { data, error } = await client.rpc("repuestos_ot_erp", {
    p_orden: orden,
  });
  const r = error ? null : repuestosOt.safeParse(data);
  const supervisa = ["admin", "vendedor"].includes(profile.rol);
  const consume = abierta && (supervisa || asignado);
  if (r && !r.success)
    return (
      <p className="erp-notice" role="alert">
        No se pudieron leer los repuestos de la orden.
      </p>
    );
  const datos = r?.data;
  return (
    <div className="mt-4">
      <h3 className="font-semibold">Repuestos de la orden</h3>
      {!datos && (
        <p className="erp-notice" role="alert">
          No se pudieron consultar los repuestos de la orden.
        </p>
      )}
      {datos && datos.reservas.length === 0 && datos.consumos.length === 0 && (
        <p className="erp-muted text-sm">
          Sin repuestos reservados ni consumidos.
        </p>
      )}
      {datos && datos.reservas.length > 0 && (
        <>
          <h4 className="mt-2 font-medium">Reservados por la cotización</h4>
          <ul className="space-y-1">
            {datos.reservas.map((x) => (
              <li key={x.id}>
                {x.nombre} <span className="erp-muted">({x.producto_id})</span>{" "}
                · {cantidadStock.format(x.cantidad)} {x.unidad} en{" "}
                {x.almacen_nombre} · {estadosReserva[x.estado]}
                {x.estado === "activa" && x.consumida > 0 && (
                  <> · faltan {cantidadStock.format(x.pendiente)}</>
                )}
                {x.motivo && <span className="erp-muted"> · {x.motivo}</span>}
                {consume && x.estado === "activa" && (
                  <ConsumirRepuesto
                    visita={visita}
                    orden={orden}
                    solicitud={randomUUID()}
                    etiqueta="Sacar del almacén"
                    reserva={x.id}
                    sugerida={x.pendiente}
                  />
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {datos && datos.consumos.length > 0 && (
        <>
          <h4 className="mt-2 font-medium">Consumidos en la orden</h4>
          <ul className="space-y-1">
            {datos.consumos.map((c) => {
              const neto = c.cantidad - c.devuelta;
              return (
                <li key={c.id}>
                  {c.nombre}{" "}
                  <span className="erp-muted">({c.producto_id})</span> ·{" "}
                  {cantidadStock.format(c.cantidad)} {c.unidad} de{" "}
                  {c.almacen_nombre}
                  {c.devuelta > 0 && (
                    <> · devuelto {cantidadStock.format(c.devuelta)}</>
                  )}
                  <span className="erp-muted">
                    {" "}
                    · {dateTime.format(new Date(c.registrado))}
                    {c.registrado_por && <> · {c.registrado_por}</>}
                    {c.nota && <> · {c.nota}</>}
                    {c.devoluciones.map((d, i) => (
                      <span key={i}>
                        {" "}
                        · Devolución de {cantidadStock.format(d.cantidad)}:{" "}
                        {d.motivo}
                      </span>
                    ))}
                  </span>
                  {supervisa && devuelve && neto > 0 && (
                    <DevolverConsumo
                      visita={visita}
                      consumo={c.id}
                      maximo={neto}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {abierta && supervisa && (
        <div className="mt-2">
          <RepuestoAdicional visita={visita} orden={orden} />
        </div>
      )}
    </div>
  );
}
