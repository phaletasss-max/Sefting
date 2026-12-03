import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { dateTime, labels } from "@/lib/sistema/taller";
import { enter } from "../../actions";
export default async function Vehicle({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; cotizar?: string }>;
}) {
  const { client, profile } = await requireAccess();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success || profile.rol === "mecanico") notFound();
  const [vehicle, visits, paramsQuery] = await Promise.all([
    client.from("vehiculos").select("*").eq("id", id.data).maybeSingle(),
    client
      .from("visitas")
      .select(
        "id,estado,ingreso,salida,kilometraje,ordenes_trabajo(garantia_hasta,descripcion)",
      )
      .eq("vehiculo_id", id.data)
      .order("ingreso", { ascending: false })
      .limit(100),
    searchParams,
  ]);
  if (!vehicle.data) notFound();
  const item = vehicle.data;
  const quoting = profile.rol !== "caja" && paramsQuery.cotizar === "1";
  const active = visits.data?.find((visit) => !visit.salida);
  const owner = await client
    .from("clientes")
    .select("nombre")
    .eq("id", item.cliente_id)
    .maybeSingle();
  return (
    <>
      <Link href="/sistema/taller" className="underline">
        Taller y vehículos
      </Link>
      <h1>{item.placa}</h1>
      <Link
        className="btn btn-outline mb-3"
        href={"/sistema/taller/vehiculo/" + item.id + "/mantenimiento"}
      >
        Mantenimientos
      </Link>
      <p>
        <Link
          href={"/sistema/historial-erp?vehiculo=" + item.id}
          className="underline"
        >
          Cotizaciones y ventas del ERP anterior
        </Link>
      </p>
      <p>
        {item.marca} {item.modelo} · {item.kilometraje.toLocaleString("es-PE")}{" "}
        km
      </p>
      {owner.data && (
        <p>
          <Link
            className="underline"
            href={"/sistema/taller?cliente=" + item.cliente_id}
          >
            Vehículos de {owner.data.nombre}
          </Link>
        </p>
      )}
      {(paramsQuery.error || visits.error) && (
        <p role="alert" className="erp-notice">
          No se pudo completar la operación.
        </p>
      )}
      {quoting && active && (
        <section id="registrar-ingreso" className="erp-panel erp-card">
          <h2>Este vehículo ya tiene una visita abierta</h2>
          <Link
            className="btn"
            href={
              ["ingresado", "cotizado", "aprobado"].includes(active.estado)
                ? "/sistema/cotizaciones/nueva?visita=" + active.id
                : "/sistema/taller/visita/" + active.id
            }
          >
            {["ingresado", "cotizado", "aprobado"].includes(active.estado)
              ? "Continuar a cotización"
              : "Abrir visita en curso"}
          </Link>
        </section>
      )}
      {profile.rol !== "caja" && !visits.error && !active && (
        <section id="registrar-ingreso" className="erp-panel erp-card">
          <h2>Registrar ingreso</h2>
          <form action={enter} className="erp-form erp-fields">
            {quoting && <input type="hidden" name="cotizar" value="1" />}
            <input type="hidden" name="vehiculo_id" value={item.id} />
            <label>
              Kilometraje
              <input
                type="number"
                name="kilometraje"
                min={item.kilometraje}
                defaultValue={item.kilometraje}
                required
              />
            </label>
            <label>
              Combustible
              <select name="combustible">
                {["vacío", "1/4", "1/2", "3/4", "lleno"].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <label>
              Daños y observaciones
              <textarea name="observaciones" maxLength={2000} />
            </label>
            <button className="btn">
              {quoting
                ? "Guardar ingreso y cotizar"
                : "Generar acta de ingreso"}
            </button>
          </form>
        </section>
      )}
      <section className="erp-panel erp-card">
        <h2>Historial</h2>
        <ol className="space-y-4">
          {visits.data?.map((visit) => (
            <li key={visit.id}>
              <Link
                className="underline"
                href={"/sistema/taller/visita/" + visit.id}
              >
                {dateTime.format(new Date(visit.ingreso))} ·{" "}
                {labels[visit.estado as keyof typeof labels]}
              </Link>
              {(Array.isArray(visit.ordenes_trabajo)
                ? visit.ordenes_trabajo
                : visit.ordenes_trabajo
                  ? [visit.ordenes_trabajo]
                  : []
              ).map((order) => (
                <div key={order.descripcion}>
                  <p>{order.descripcion}</p>
                  {order.garantia_hasta && (
                    <p>
                      Garantía{" "}
                      {order.garantia_hasta >=
                      new Intl.DateTimeFormat("sv-SE", {
                        timeZone: "America/Lima",
                      }).format(new Date())
                        ? "vigente"
                        : "vencida"}{" "}
                      · {order.garantia_hasta}
                    </p>
                  )}
                </div>
              ))}
            </li>
          ))}
        </ol>
        {!visits.data?.length && <p>Sin visitas registradas.</p>}
      </section>
    </>
  );
}
