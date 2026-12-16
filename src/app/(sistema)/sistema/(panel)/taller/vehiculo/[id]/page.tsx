import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { dateTime, labels } from "@/lib/sistema/taller";
import { registrarIngreso } from "../../actions";
import { FormularioActa } from "../../formulario-acta";
import { puntosAdicionalesActa } from "@/lib/sistema/catalogos";
import { Desplegable } from "@/components/sistema/desplegable";
import {
  etiquetaCombustible,
  etiquetaTransmision,
} from "@/lib/sistema/vehiculo-ficha";
import { FormularioFicha } from "./ficha";
import { etiquetaRelacion } from "@/lib/sistema/propietarios";
import {
  diasAlerta,
  fechaCorta,
  textoVencimiento,
} from "@/lib/sistema/vencimientos";
import { FormularioVencimientos } from "./vencimientos";
import {
  CambiarPropietario,
  CerrarVinculo,
  VincularCliente,
} from "./propietarios";
export default async function Vehicle({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { client, profile } = await requireAccess();
  const adicionales = await puntosAdicionalesActa(client);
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
  const edita = profile.rol !== "caja";
  const [owner, vinculos, clientes] = await Promise.all([
    client
      .from("clientes")
      .select("nombre")
      .eq("id", item.cliente_id)
      .maybeSingle(),
    client
      .from("propietarios_vehiculo")
      .select(
        "id,cliente_id,relacion,principal,desde,hasta,motivo_fin,cliente:clientes(nombre,documento)",
      )
      .eq("vehiculo_id", item.id)
      .order("hasta", { ascending: false, nullsFirst: true })
      .order("principal", { ascending: false })
      .order("desde", { ascending: false }),
    edita
      ? client
          .from("clientes")
          .select("id,nombre")
          .eq("activo", true)
          .order("nombre")
          .limit(250)
      : null,
  ]);
  const listaVinculos = (vinculos.data ?? []).map((v) => ({
    ...v,
    cliente: Array.isArray(v.cliente) ? v.cliente[0] : v.cliente,
  }));
  const vigentes = listaVinculos.filter((v) => !v.hasta);
  const anteriores = listaVinculos.filter((v) => v.hasta);
  const fecha = fechaCorta;
  const hoy = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Lima",
  }).format(new Date());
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
      <p>
        {[
          ["SOAT", item.soat_vence],
          ["Revisión técnica", item.revision_tecnica_vence],
        ].map(([nombre, vence], i) => {
          const dias = vence
            ? Math.round(
                (Date.parse(vence + "T00:00:00Z") -
                  Date.parse(hoy + "T00:00:00Z")) /
                  86_400_000,
              )
            : null;
          return (
            <span
              key={nombre}
              className={
                dias !== null && dias <= diasAlerta ? "font-medium" : ""
              }
            >
              {i > 0 && " · "}
              {nombre}:{" "}
              {vence
                ? `${fechaCorta(vence)}${dias !== null && dias <= diasAlerta ? ` (${textoVencimiento(dias)})` : ""}`
                : "sin registrar"}
            </span>
          );
        })}
      </p>
      {profile.rol !== "caja" && (
        <Desplegable
          etiqueta="SOAT y revisión técnica"
          etiquetaAbierta="Cerrar"
        >
          <FormularioVencimientos vehiculo={item} />
        </Desplegable>
      )}
      <section className="erp-panel erp-card">
        <h2>Propietario y conductores</h2>
        <ul className="space-y-2">
          {vigentes.map((v) => (
            <li key={v.id}>
              <strong>
                {v.principal
                  ? "Propietario principal"
                  : etiquetaRelacion[v.relacion]}
                :
              </strong>{" "}
              <Link
                className="underline"
                href={"/sistema/clientes/" + v.cliente_id}
              >
                {v.cliente?.nombre}
              </Link>
              {v.cliente?.documento && <> · {v.cliente.documento}</>}
              <span className="erp-muted"> · desde {fecha(v.desde)}</span>
              {edita && !v.principal && (
                <Desplegable
                  etiqueta="Cerrar vínculo"
                  etiquetaAbierta="Cancelar"
                >
                  <CerrarVinculo vehiculo={item.id} id={v.id} />
                </Desplegable>
              )}
            </li>
          ))}
        </ul>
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
        {edita && (
          <>
            <Desplegable
              etiqueta="Agregar conductor o encargado"
              etiquetaAbierta="Cerrar"
            >
              <VincularCliente
                vehiculo={item.id}
                clientes={clientes?.data ?? []}
              />
            </Desplegable>
            <Desplegable
              etiqueta="Cambiar propietario"
              etiquetaAbierta="Cerrar"
            >
              <CambiarPropietario
                vehiculo={item.id}
                clientes={(clientes?.data ?? []).filter(
                  (c) => c.id !== item.cliente_id,
                )}
              />
            </Desplegable>
          </>
        )}
        {anteriores.length > 0 && (
          <details>
            <summary>Propietarios y conductores anteriores</summary>
            <ul className="space-y-1">
              {anteriores.map((v) => (
                <li key={v.id}>
                  {v.principal ? "Propietario" : etiquetaRelacion[v.relacion]}:{" "}
                  {v.cliente?.nombre} · {fecha(v.desde)} al {fecha(v.hasta!)}
                  {v.motivo_fin && (
                    <span className="erp-muted"> · {v.motivo_fin}</span>
                  )}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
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
              Recibe el vehículo para el diagnóstico: kilometraje, combustible,
              motivo y fotos. El acta de ingreso se emite y firma desde la
              visita cuando el cliente autorice la cotización.
            </p>
            <FormularioActa
              accion={registrarIngreso}
              tipo="ingreso"
              ocultos={{ vehiculo_id: item.id }}
              inicial={{ kilometraje: item.kilometraje }}
              kilometrajeMinimo={item.kilometraje}
              boton="Registrar recepción"
              adicionales={adicionales}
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
