import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { dateTime, labels } from "@/lib/sistema/taller";
import { registrarIngreso } from "../../actions";
import { FormularioActa } from "../../formulario-acta";
import { Desplegable } from "@/components/sistema/desplegable";
import {
  etiquetaCombustible,
  etiquetaTransmision,
} from "@/lib/sistema/vehiculo-ficha";
import { FormularioFicha } from "./ficha";
export default async function Vehicle({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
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
        {item.marca} {item.modelo}
        {item.version && <> {item.version}</>} ·{" "}
        {item.kilometraje.toLocaleString("es-PE")} km
      </p>
      {(item.motor || item.combustible || item.transmision || item.anio) && (
        <p className="erp-muted">
          {[
            item.anio,
            item.motor && "Motor " + item.motor,
            item.combustible && etiquetaCombustible[item.combustible],
            item.transmision &&
              "Transmisión " +
                etiquetaTransmision[item.transmision].toLowerCase(),
            item.color,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}
      {paramsQuery.error === "ficha" && (
        <p role="alert" className="erp-notice">
          El vehículo se registró, pero faltó guardar sus datos técnicos.
          Complétalos en la ficha.
        </p>
      )}
      {profile.rol !== "caja" && (
        <Desplegable etiqueta="Editar ficha técnica" etiquetaAbierta="Cerrar">
          <FormularioFicha vehiculo={item} />
        </Desplegable>
      )}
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
      {profile.rol !== "caja" &&
        !visits.data?.some((visit) => !visit.salida) && (
          <section id="registrar-ingreso" className="erp-panel erp-card">
            <h2>Registrar ingreso</h2>
            <p className="erp-muted text-sm">
              Revisa el vehículo con quien lo deja. Al registrar se genera el
              acta de ingreso para imprimirla y firmarla.
            </p>
            <FormularioActa
              accion={registrarIngreso}
              tipo="ingreso"
              ocultos={{ vehiculo_id: item.id }}
              inicial={{ kilometraje: item.kilometraje }}
              kilometrajeMinimo={item.kilometraje}
              boton="Generar acta de ingreso"
              evidencia={{ vehiculo: item.id, obligatorias: true }}
            />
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
