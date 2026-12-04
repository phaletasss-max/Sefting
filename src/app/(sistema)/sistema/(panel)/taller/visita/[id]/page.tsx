import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { dateTime, labels, sol } from "@/lib/sistema/taller";
import {
  estadosCotizacionAprobada,
  rolesRegistrarVenta,
} from "@/lib/sistema/ventas";
import { advance } from "../../actions";
import { EditarCotizacion, RetirarSinTrabajo } from "./correcciones";
export default async function Visit({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { client, profile } = await requireAccess();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success || profile.rol === "mecanico") notFound();
  const [result, acts, quotes, orders, workers, ventaVigente, paramsQuery] =
    await Promise.all([
      client.from("visitas").select("*").eq("id", id.data).maybeSingle(),
      client
        .from("actas")
        .select("tipo,kilometraje,combustible,observaciones,registrada")
        .eq("visita_id", id.data)
        .order("registrada"),
      client
        .from("cotizaciones")
        .select("descripcion,subtotal,igv,total,rechazada,motivo_rechazo")
        .eq("visita_id", id.data)
        .maybeSingle(),
      client
        .from("ordenes_trabajo")
        .select("descripcion,operador_id,garantia_hasta")
        .eq("visita_id", id.data)
        .maybeSingle(),
      client.rpc("mecanicos_taller"),
      client
        .from("ventas_taller")
        .select("id")
        .eq("visita_id", id.data)
        .is("anulada", null)
        .maybeSingle(),
      searchParams,
    ]);
  if (!result.data) notFound();
  const visit = result.data;
  const state = visit.estado as keyof typeof labels;
  const next = {
    ingresado: "cotizado",
    cotizado: "aprobado",
    aprobado: "en_proceso",
    en_proceso: "listo",
    listo: "entregado",
    entregado: null,
  }[state];
  const actions = {
    ingresado: "Registrar cotización",
    cotizado: "Registrar aprobación",
    aprobado: "Asignar y generar orden",
    en_proceso: "Marcar listo",
    listo: "Generar acta de salida",
    entregado: "",
  };
  const puedeCorregir =
    ["admin", "vendedor"].includes(profile.rol) &&
    !ventaVigente.error &&
    !ventaVigente.data;
  const assigned = Array.isArray(workers.data)
    ? workers.data.find((worker) => worker.id === orders.data?.operador_id)
    : null;
  return (
    <>
      <Link
        className="underline"
        href={"/sistema/taller/vehiculo/" + visit.vehiculo_id}
      >
        Volver al vehículo
      </Link>
      <h1>Visita · {labels[state]}</h1>
      <p>{dateTime.format(new Date(visit.ingreso))}</p>
      {["admin", "caja"].includes(profile.rol) && (
        <p>
          <Link
            className="underline"
            href={"/sistema/facturacion?visita=" + visit.id}
          >
            Registrar o consultar documentos de servicio
          </Link>
        </p>
      )}
      {paramsQuery.error && (
        <p className="erp-notice" role="alert">
          No se pudo registrar el cambio. Revisa los datos y el estado actual.
        </p>
      )}
      {acts.data?.map((act) => (
        <section className="erp-panel erp-card" key={act.tipo}>
          <h2>Acta de {act.tipo}</h2>
          <a
            className="underline"
            href={"/sistema/documento/" + act.tipo + "/" + visit.id}
          >
            Descargar acta PDF
          </a>
          <p>
            {dateTime.format(new Date(act.registrada))} · {act.kilometraje} km
          </p>
          {act.combustible && <p>Combustible: {act.combustible}</p>}
          {act.observaciones && <p>{act.observaciones}</p>}
        </section>
      ))}
      {quotes.data && (
        <section className="erp-panel erp-card">
          <h2>Cotización</h2>
          <a
            className="underline"
            href={"/sistema/documento/cotizacion/" + visit.id}
          >
            Descargar cotización PDF
          </a>
          <p>{quotes.data.descripcion}</p>
          <p>
            Subtotal {sol.format(quotes.data.subtotal)} · IGV{" "}
            {sol.format(quotes.data.igv)} · Total{" "}
            {sol.format(quotes.data.total)}
          </p>
          {quotes.data.rechazada && (
            <p className="erp-notice" role="status">
              Cotización rechazada · {quotes.data.motivo_rechazo}
            </p>
          )}
          {puedeCorregir &&
            !quotes.data.rechazada &&
            (["cotizado", "aprobado"].includes(state) ||
              profile.rol === "admin") && (
              <EditarCotizacion
                visita={visit.id}
                descripcion={quotes.data.descripcion}
                subtotal={Number(quotes.data.subtotal)}
                aprobada={state === "aprobado"}
              />
            )}
          {!quotes.data.rechazada &&
            estadosCotizacionAprobada.includes(state) &&
            quotes.data.subtotal > 0 &&
            rolesRegistrarVenta.includes(profile.rol) && (
              <Link
                className="btn btn-outline"
                href={`/sistema/ventas/nueva?visita=${visit.id}`}
              >
                Registrar o ver venta
              </Link>
            )}
          {profile.rol === "caja" &&
            estadosCotizacionAprobada.includes(state) && (
              <Link
                className="btn btn-outline"
                href={`/sistema/ventas?visita=${visit.id}`}
              >
                Consultar venta y registrar cobro
              </Link>
            )}
        </section>
      )}
      {orders.data && (
        <section className="erp-panel erp-card">
          <h2>Orden de trabajo</h2>
          <a
            className="underline"
            href={"/sistema/documento/orden/" + visit.id}
          >
            Descargar orden PDF
          </a>
          <p>{orders.data.descripcion}</p>
          {assigned && <p>Responsable: {assigned.nombre}</p>}
          {orders.data.garantia_hasta && (
            <p>Garantía hasta {orders.data.garantia_hasta}</p>
          )}
        </section>
      )}
      {puedeCorregir &&
        ["ingresado", "cotizado", "aprobado"].includes(state) && (
          <RetirarSinTrabajo
            visita={visit.id}
            kilometraje={visit.kilometraje}
          />
        )}
      {next && profile.rol !== "caja" && (
        <section className="erp-panel erp-card">
          <form action={advance} className="erp-form erp-fields">
            <input type="hidden" name="id" value={visit.id} />
            <input type="hidden" name="estado" value={next} />
            {state === "ingresado" && (
              <>
                <label>
                  Descripción del trabajo
                  <textarea name="descripcion" required maxLength={1000} />
                </label>
                <label>
                  Subtotal sin IGV
                  <input
                    name="subtotal"
                    type="number"
                    min={0}
                    step=".01"
                    required
                  />
                </label>
              </>
            )}
            {state === "aprobado" && (
              <>
                <label>
                  Mecánico
                  <select name="operador_id" required>
                    <option value="">Selecciona un mecánico</option>
                    {Array.isArray(workers.data) &&
                      workers.data.map((user) => (
                        <option key={user.id} value={user.id}>
                          {user.nombre}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Instrucciones de trabajo
                  <textarea name="instrucciones" required maxLength={1000} />
                </label>
                <label>
                  Garantía en días
                  <input
                    name="garantia_dias"
                    type="number"
                    min={0}
                    max={3650}
                    defaultValue={0}
                    required
                  />
                </label>
              </>
            )}
            {state === "listo" && (
              <>
                <label>
                  Kilometraje de salida
                  <input
                    name="kilometraje"
                    type="number"
                    min={visit.kilometraje}
                    defaultValue={visit.kilometraje}
                    required
                  />
                </label>
                <label>
                  Observaciones
                  <textarea name="observaciones" maxLength={2000} />
                </label>
              </>
            )}
            <button className="btn">{actions[state]}</button>
          </form>
        </section>
      )}
    </>
  );
}
