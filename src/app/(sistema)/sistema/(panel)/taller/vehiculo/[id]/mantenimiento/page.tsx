import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { dateTime } from "@/lib/sistema/taller";
import { programar, resolver } from "./actions";

const dateInLima = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Lima",
});
const kmFormat = new Intl.NumberFormat("es-PE");
export default async function Maintenance({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { client, profile } = await requireAccess();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success || profile.rol === "mecanico") notFound();
  const [vehicle, records, visits, status] = await Promise.all([
    client
      .from("vehiculos")
      .select("id,placa,kilometraje")
      .eq("id", id.data)
      .maybeSingle(),
    client
      .from("mantenimientos")
      .select("id,descripcion,registrado,proximo_km,proxima_fecha,estado")
      .eq("vehiculo_id", id.data)
      .order("registrado", { ascending: false })
      .limit(100),
    client
      .from("visitas")
      .select("id,salida")
      .eq("vehiculo_id", id.data)
      .eq("estado", "entregado")
      .order("salida", { ascending: false })
      .limit(30),
    searchParams,
  ]);
  if (!vehicle.data) notFound();
  const car = vehicle.data;
  const writable = ["admin", "vendedor"].includes(profile.rol);
  const today = dateInLima.format(new Date());
  return (
    <>
      <Link className="underline" href={"/sistema/taller/vehiculo/" + car.id}>
        Volver a la ficha
      </Link>
      <h1>Mantenimientos · {car.placa}</h1>
      <p>
        Último kilometraje registrado: {kmFormat.format(car.kilometraje)} km
      </p>
      {(status.error || records.error || visits.error) && (
        <p className="erp-notice" role="alert">
          No se pudo completar la operación.
        </p>
      )}
      {writable && (
        <section className="erp-panel erp-card">
          <h2>Programar próximo mantenimiento</h2>
          {visits.data?.length ? (
            <form action={programar} className="erp-form erp-fields">
              <input name="vehiculo" type="hidden" value={car.id} />
              <label>
                Visita entregada
                <select name="visita" required>
                  {visits.data.map((v) => (
                    <option key={v.id} value={v.id}>
                      {dateTime.format(new Date(v.salida))}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Detalle
                <textarea name="detalle" required maxLength={1000} />
              </label>
              <label>
                Próximo kilometraje
                <input
                  name="siguiente_km"
                  type="number"
                  min={car.kilometraje + 1}
                  max={5000000}
                />
              </label>
              <label>
                Próxima fecha
                <input name="siguiente_fecha" type="date" />
              </label>
              <p className="erp-muted">
                Indica una fecha, un kilometraje o ambos.
              </p>
              <button className="btn">Guardar programación</button>
            </form>
          ) : (
            <p>
              Completa la entrega de una visita para programar un mantenimiento.
            </p>
          )}
        </section>
      )}
      <section className="erp-panel erp-card">
        <h2>Programaciones</h2>
        {!records.data?.length && <p>Sin mantenimientos programados.</p>}
        <ul className="space-y-4">
          {records.data?.map((item) => {
            const due =
              item.estado === "programado" &&
              ((item.proxima_fecha && item.proxima_fecha <= today) ||
                (item.proximo_km !== null &&
                  item.proximo_km <= car.kilometraje));
            return (
              <li
                key={item.id}
                className="border-b border-zinc-400 pb-3 last:border-0"
              >
                <p className="font-semibold">{item.descripcion}</p>
                <p>
                  {due
                    ? "Por atender"
                    : item.estado === "programado"
                      ? "Programado"
                      : item.estado === "atendido"
                        ? "Atendido"
                        : "Anulado"}
                </p>
                {item.proxima_fecha && (
                  <p>Fecha prevista: {item.proxima_fecha}</p>
                )}
                {item.proximo_km !== null && (
                  <p>
                    Kilometraje previsto: {kmFormat.format(item.proximo_km)} km
                  </p>
                )}
                {writable && item.estado === "programado" && (
                  <form action={resolver} className="mt-2 flex flex-wrap gap-2">
                    <input name="vehiculo" type="hidden" value={car.id} />
                    <input name="registro" type="hidden" value={item.id} />
                    <button
                      className="btn"
                      name="nuevo_estado"
                      value="atendido"
                    >
                      Marcar atendido
                    </button>
                    <button
                      className="btn btn-outline"
                      name="nuevo_estado"
                      value="anulado"
                    >
                      Anular programación
                    </button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}
