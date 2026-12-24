import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import {
  estadosRevision,
  etiquetaCalidad,
  puntosDe,
  revisionGuardada,
} from "@/lib/sistema/actas";
import { requireAccess } from "@/lib/sistema/auth";
import { EstadoFiscalVisita } from "@/components/sistema/estado-fiscal-visita";
import { Desplegable } from "@/components/sistema/desplegable";
import { dateTime, labels, sol } from "@/lib/sistema/taller";
import { diasTaller, hitosTaller } from "@/lib/sistema/seguimiento-taller";
import {
  estadosCotizacionAprobada,
  rolesRegistrarVenta,
} from "@/lib/sistema/ventas";
import { advance, registrarSalida } from "../../actions";
import { FormularioActa, type InicialActa } from "../../formulario-acta";
import { puntosAdicionalesActa } from "@/lib/sistema/catalogos";
import { describirDano } from "@/lib/sistema/danos-vehiculo";
import { completarActa } from "./actions";
import type { PropuestaMantenimiento } from "@/lib/sistema/mantenimiento-propuesta";
import { EvidenciasVisita, FirmasActa } from "./evidencias";
import { VersionesFirmaActa } from "./versiones-firma";
import {
  estadosCotizacion,
  fechaVigenciaCotizacion,
  puedeGestionarCotizaciones,
} from "@/lib/sistema/cotizaciones";
import { alcancePrincipal } from "@/lib/sistema/alcance-venta";
import { RevisionAlcance } from "../../orden/alcance";
import { ConciliacionOrden } from "../../orden/conciliacion";
import { PanelOrden } from "../../orden/panel";
import { LineaTiempoOrden } from "../../orden/linea-tiempo";
import {
  AutorizarEntrega,
  EditarCotizacion,
  RetirarSinTrabajo,
} from "./correcciones";
import { CorreoDocumento } from "../../../correo-documento";
import { PortalCliente, type DatosMensajes } from "./portal";
import { clavesPlantilla } from "@/lib/sistema/plantillas";

const estadoEntrega = z.object({
  requiere_cobro: z.boolean(),
  venta_id: z.string().nullable(),
  total: z.coerce.number(),
  cobrado: z.coerce.number(),
  saldo: z.coerce.number(),
  habilitada: z.boolean(),
  autorizacion: z
    .object({
      motivo: z.string(),
      saldo: z.coerce.number(),
      autorizada: z.string(),
      autorizada_por: z.string(),
    })
    .nullable(),
});

const enlacePortalActual = z
  .object({ emitido: z.string(), vence: z.string(), vigente: z.boolean() })
  .nullable();

const etiquetaEstado = Object.fromEntries(estadosRevision) as Record<
  string,
  string
>;
const diaLima = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Lima",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const cantidadCotizada = new Intl.NumberFormat("es-PE", {
  maximumFractionDigits: 3,
});
const resumenComercial =
  "id,codigo,version,estado,creada,vence,aprobada_en,subtotal,igv,total,lineas,visita_id,reemplazada_por,presupuesto_global";
type LineaAutorizada = {
  cantidad: number;
  unidad: string;
  descripcion: string;
};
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
  const hoy = diaLima.format(new Date());
  const consultaComercial = () =>
    client
      .from("resumen_cotizaciones_erp")
      .select(resumenComercial)
      .eq("visita_id", id.data)
      .eq("presupuesto_global", false);
  const adicionales = await puntosAdicionalesActa(client);
  const [
    result,
    acts,
    quotes,
    cotizacionReciente,
    cotizacionEnviada,
    orders,
    workers,
    ventaVigente,
    paramsQuery,
  ] = await Promise.all([
    client.from("visitas").select("*").eq("id", id.data).maybeSingle(),
    client
      .from("actas")
      .select(
        "tipo,kilometraje,combustible,observaciones,registrada,revision,firmante_nombre,firmante_documento,firmante_calidad,conforme,observacion_cliente",
      )
      .eq("visita_id", id.data)
      .order("registrada"),
    client
      .from("cotizaciones")
      .select("descripcion,subtotal,igv,total,rechazada,motivo_rechazo,creada")
      .eq("visita_id", id.data)
      .maybeSingle(),
    consultaComercial()
      .is("reemplazada_por", null)
      .order("creada", { ascending: false })
      .order("id")
      .limit(1)
      .maybeSingle(),
    consultaComercial()
      .is("reemplazada_por", null)
      .eq("estado", "enviada")
      .gte("vence", hoy)
      .order("creada", { ascending: false })
      .order("id")
      .limit(1)
      .maybeSingle(),
    client
      .from("ordenes_trabajo")
      .select(
        "id,codigo,estado,descripcion,operador_id,garantia_hasta,creada,finalizada",
      )
      .eq("visita_id", id.data)
      .maybeSingle(),
    client.rpc("mecanicos_taller"),
    client
      .from("ventas_taller")
      .select("id,registrada")
      .eq("visita_id", id.data)
      .is("anulada", null)
      .maybeSingle(),
    searchParams,
  ]);
  if (!result.data) notFound();
  const visit = result.data;
  const state = visit.estado as keyof typeof labels;
  const [cotizacionAprobada, estadoEntregaResult] = await Promise.all([
    visit.cotizacion_aprobada_id
      ? cotizacionReciente.data?.id === visit.cotizacion_aprobada_id
        ? cotizacionReciente
        : consultaComercial()
            .eq("id", visit.cotizacion_aprobada_id)
            .maybeSingle()
      : state === "entregado" && !quotes.error && !quotes.data
        ? consultaComercial()
            .eq("estado", "aprobada")
            .order("aprobada_en", { ascending: false })
            .order("id")
            .limit(1)
            .maybeSingle()
        : null,
    state === "listo" || state === "entregado"
      ? client.rpc("estado_entrega_erp", { p_visita: visit.id })
      : null,
  ]);
  const cotizacion =
    cotizacionAprobada?.data ??
    (visit.cotizacion_aprobada_id
      ? null
      : (cotizacionEnviada.data ?? cotizacionReciente.data));
  const cotizacionOficial =
    !!cotizacion && cotizacion.id === visit.cotizacion_aprobada_id;
  const estadoComercial =
    cotizacion?.estado === "enviada" && cotizacion.vence < hoy
      ? "vencida"
      : (cotizacion?.estado as keyof typeof estadosCotizacion | undefined);
  const errorCotizacion = !!(
    cotizacionReciente.error ||
    cotizacionEnviada.error ||
    cotizacionAprobada?.error ||
    (visit.cotizacion_aprobada_id && !cotizacion)
  );
  const presupuestoGlobalVigente = !!quotes.data && !quotes.data.rechazada;
  const siguiente =
    state === "cotizado" && presupuestoGlobalVigente
      ? { estado: "aprobado", etiqueta: "Registrar aprobación" }
      : state === "aprobado" && (presupuestoGlobalVigente || cotizacionOficial)
        ? { estado: "en_proceso", etiqueta: "Asignar y generar orden" }
        : state === "en_proceso"
          ? { estado: "listo", etiqueta: "Marcar listo" }
          : null;
  const autorizadas: LineaAutorizada[] = cotizacionOficial
    ? cotizacion.lineas
    : [];
  const detalleAutorizado = autorizadas
    .map(
      (linea) =>
        `${cantidadCotizada.format(linea.cantidad)} ${linea.unidad} · ${linea.descripcion}`,
    )
    .join("\n");
  const instrucciones =
    detalleAutorizado.length > 1000
      ? `Ver cotización ${cotizacion?.codigo} · versión ${cotizacion?.version}`
      : detalleAutorizado ||
        (presupuestoGlobalVigente ? quotes.data?.descripcion : "");
  const puedeCorregir =
    puedeGestionarCotizaciones(profile.rol) &&
    !ventaVigente.error &&
    !ventaVigente.data;
  const alcance =
    puedeCorregir &&
    cotizacionOficial &&
    !errorCotizacion &&
    !orders.error &&
    orders.data &&
    !visit.salida &&
    ["en_proceso", "listo"].includes(state) &&
    !["cancelado", "entregado"].includes(orders.data.estado)
      ? alcancePrincipal(
          cotizacion,
          visit.id,
          orders.data.id,
          visit.cotizacion_aprobada_id,
        )
      : null;
  const puedeActas = puedeGestionarCotizaciones(profile.rol);
  const puedeCotizar =
    puedeCorregir &&
    orders.data?.estado !== "cancelado" &&
    ["ingresado", "cotizado"].includes(state) &&
    !visit.salida &&
    !quotes.error &&
    !quotes.data &&
    !errorCotizacion &&
    (!cotizacion || estadoComercial === "rechazada");
  // Lo que falta para entregar: venta registrada y cobrada, o autorización del administrador.
  const entrega = estadoEntrega.safeParse(estadoEntregaResult?.data).data;
  const actas = (acts.data ?? []).map((act) => ({
    ...act,
    revisada: revisionGuardada.safeParse(act.revision).data ?? null,
  }));
  const actaIngreso = actas.find((act) => act.tipo === "ingreso");
  // PT-16.4: la salida muestra al lado las fotos vigentes del ingreso.
  const fotosIngreso =
    state === "listo"
      ? ((
          await client
            .from("fotos_visita")
            .select("tipo,ruta")
            .eq("visita_id", visit.id)
            .eq("momento", "ingreso")
            .is("anulada", null)
        ).data ?? [])
      : [];
  // PT-17.1: siguiente mantenimiento propuesto según el servicio de la visita.
  const propuesta =
    state === "listo" && puedeActas
      ? (((await client.rpc("propuesta_mantenimiento", { p_visita: visit.id }))
          .data ?? null) as PropuestaMantenimiento | null)
      : null;
  // La salida parte de cómo entró el vehículo y de quién lo dejó.
  const inicialSalida: InicialActa = {
    combustible: actaIngreso?.combustible,
    revision: actaIngreso?.revisada,
    firmante_nombre: actaIngreso?.firmante_nombre,
    firmante_documento: actaIngreso?.firmante_documento,
    firmante_calidad: actaIngreso?.firmante_calidad,
  };
  const dias = diasTaller(
    visit.ingreso,
    visit.salida ?? new Date().toISOString(),
  );
  const hitos = hitosTaller({
    ingreso: visit.ingreso,
    salida: visit.salida,
    cotizacion: quotes.data?.creada ?? cotizacion?.creada,
    orden: orders.data?.creada,
    finalizada: orders.data?.finalizada,
    venta: ventaVigente.data?.registrada,
    actas,
  });
  const parcial = !!(
    acts.error ||
    quotes.error ||
    errorCotizacion ||
    orders.error ||
    ventaVigente.error
  );
  // PT-25.1 y PT-25.3: enlace del portal del cliente.
  const ordenPortal =
    orders.data?.id &&
    orders.data.estado !== "cancelado" &&
    ["admin", "vendedor"].includes(profile.rol)
      ? orders.data.id
      : null;
  const [portalQuery, plantillasQuery, clienteQuery, vehiculoQuery] =
    ordenPortal
      ? await Promise.all([
          client.rpc("enlace_portal_erp", { p_orden: ordenPortal }),
          client
            .from("plantillas_mensaje")
            .select("clave,nombre,cuerpo")
            .neq("clave", "recordatorio_mantenimiento")
            .order("orden"),
          client
            .from("clientes")
            .select("nombre,whatsapp")
            .eq("id", visit.cliente_id)
            .maybeSingle(),
          client
            .from("vehiculos")
            .select("placa")
            .eq("id", visit.vehiculo_id)
            .maybeSingle(),
        ])
      : [null, null, null, null];
  const enlacePortal =
    enlacePortalActual.safeParse(portalQuery?.data).data ?? null;
  // PT-26.2: mensajes por WhatsApp con las plantillas.
  const plantillasOrden = z
    .array(
      z.object({
        clave: z.enum(clavesPlantilla),
        nombre: z.string(),
        cuerpo: z.string(),
      }),
    )
    .safeParse(plantillasQuery?.data);
  const mensajes: DatosMensajes | null =
    plantillasOrden.success && clienteQuery?.data && vehiculoQuery?.data
      ? {
          plantillas: plantillasOrden.data,
          cliente: clienteQuery.data.nombre,
          whatsapp: clienteQuery.data.whatsapp ?? null,
          placa: vehiculoQuery.data.placa,
          total: cotizacionOficial ? sol.format(cotizacion.total) : null,
        }
      : null;
  return (
    <>
      <Link
        className="underline"
        href={"/sistema/taller/vehiculo/" + visit.vehiculo_id}
      >
        Volver al vehículo
      </Link>
      <h1>
        {orders.data?.codigo ?? "Visita"} · {labels[state]}
      </h1>
      <p>
        {dateTime.format(new Date(visit.ingreso))} ·{" "}
        {dias === null ? "Estancia no verificable" : dias + " días calendario"}
      </p>
      <section className="erp-panel erp-card">
        <h2>Seguimiento del servicio</h2>
        {parcial && (
          <p role="alert" className="erp-notice">
            No se pudieron consultar todos los registros. El seguimiento puede
            estar incompleto.
          </p>
        )}
        <ol className="space-y-2 border-l border-slate-400/50 pl-4">
          {hitos.map((h) => (
            <li key={h.clave}>
              <strong>{h.titulo}</strong>
              <p className="erp-muted text-sm">
                {dateTime.format(new Date(h.fecha))}
              </p>
            </li>
          ))}
        </ol>
      </section>
      {ordenPortal && (
        <PortalCliente
          orden={ordenPortal}
          visita={visit.id}
          actual={enlacePortal}
          mensajes={mensajes}
        />
      )}
      {cotizacionOficial && orders.data?.id && visit.cotizacion_aprobada_id && (
        <ConciliacionOrden
          client={client}
          profile={profile}
          orden={orders.data.id}
          cotizacion={cotizacion}
          aprobadaId={visit.cotizacion_aprobada_id}
        />
      )}
      {alcance && (
        <>
          <section className="erp-panel erp-card">
            <h2>Cotizaciones adicionales</h2>
            <Link
              className="btn btn-outline"
              href={"/sistema/taller/adicionales/" + alcance.orden_id}
            >
              Ver borradores adicionales
            </Link>
            {orders.data?.estado === "en_reparacion" ||
            orders.data?.estado === "esperando_repuestos" ? (
              <Link
                className="btn"
                href={"/sistema/cotizaciones/nueva?orden=" + alcance.orden_id}
              >
                Preparar adicional
              </Link>
            ) : null}
          </section>
          <RevisionAlcance key={alcance.id} cotizacion={alcance} />
        </>
      )}
      <LineaTiempoOrden
        client={client}
        profile={profile}
        visita={visit.id}
        abierta={!visit.salida}
      />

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
      {!quotes.data && (puedeCotizar || cotizacion) && (
        <section className="erp-panel erp-card">
          <h2>Cotización del servicio</h2>
          {cotizacion && (
            <>
              <p>
                <strong>{cotizacion.codigo}</strong> · Versión{" "}
                {cotizacion.version}
                {estadoComercial && (
                  <> · {estadosCotizacion[estadoComercial]}</>
                )}
              </p>
              {cotizacionOficial && (
                <p>
                  Aprobada para esta visita
                  {cotizacion.aprobada_en && (
                    <> el {dateTime.format(new Date(cotizacion.aprobada_en))}</>
                  )}
                </p>
              )}
              {estadoComercial === "enviada" && (
                <p>
                  Vence el{" "}
                  {fechaVigenciaCotizacion.format(
                    new Date(cotizacion.vence + "T00:00:00Z"),
                  )}
                </p>
              )}
              <dl className="erp-grid">
                <div>
                  <dt>Subtotal</dt>
                  <dd>{sol.format(cotizacion.subtotal)}</dd>
                </div>
                <div>
                  <dt>IGV</dt>
                  <dd>{sol.format(cotizacion.igv)}</dd>
                </div>
                <div>
                  <dt>Total</dt>
                  <dd>{sol.format(cotizacion.total)}</dd>
                </div>
              </dl>
            </>
          )}
          <div className="flex flex-wrap gap-2">
            {cotizacion && (
              <Link
                className="btn btn-outline"
                href={"/sistema/cotizaciones/" + cotizacion.id}
              >
                Ver cotización {cotizacion.codigo}
              </Link>
            )}
            {cotizacion && (
              <>
                <a
                  className="btn btn-outline"
                  href={"/sistema/cotizaciones/" + cotizacion.id + "/pdf"}
                  target="_blank"
                  rel="noopener"
                >
                  Ver PDF cotización
                </a>
                <a
                  className="btn btn-outline"
                  href={
                    "/sistema/cotizaciones/" +
                    cotizacion.id +
                    "/pdf?descargar=1"
                  }
                >
                  Descargar PDF
                </a>
              </>
            )}
            {puedeCotizar && (
              <Link
                className="btn"
                href={"/sistema/cotizaciones/nueva?visita=" + visit.id}
              >
                Registrar cotización
              </Link>
            )}
          </div>
        </section>
      )}
      {["admin", "caja"].includes(profile.rol) && (
        <EstadoFiscalVisita
          client={client}
          venta={ventaVigente.data?.id ?? null}
          ventaError={!!ventaVigente.error}
        />
      )}
      {paramsQuery.error && (
        <p className="erp-notice" role="alert">
          No se pudo registrar el cambio. Revisa los datos y el estado actual.
        </p>
      )}
      {actas.map((act) => {
        // PT-20/21: sin revisión, el ingreso es la recepción preliminar; el acta se emite y
        // firma cuando el cliente autoriza la cotización (la base lo exige).
        const preliminar = act.tipo === "ingreso" && !act.revisada;
        // La base comprueba además la cotización vigente (aprobada o convertida).
        const autorizada =
          ["aprobado", "en_proceso", "listo"].includes(visit.estado) &&
          orders.data?.estado !== "cancelado";
        const titulo =
          act.tipo === "ingreso"
            ? preliminar
              ? "Recepción preliminar del vehículo"
              : "Acta de ingreso"
            : "Acta de salida y conformidad";
        const observados = act.revisada
          ? puntosDe(act.revisada).filter(
              ([clave]) =>
                act.revisada?.items[clave] &&
                act.revisada.items[clave] !== "bien",
            )
          : [];
        return (
          <section className="erp-panel erp-card" key={act.tipo}>
            <h2>{titulo}</h2>
            <a
              className="btn btn-outline"
              href={"/sistema/documento/" + act.tipo + "/" + visit.id}
              target="_blank"
              rel="noopener"
            >
              Ver / imprimir acta
            </a>
            <a
              className="btn btn-outline"
              href={
                "/sistema/documento/" +
                act.tipo +
                "/" +
                visit.id +
                "?descargar=1"
              }
            >
              Descargar PDF
            </a>
            <a
              className="btn btn-outline"
              href={
                "/sistema/documento/" + act.tipo + "/" + visit.id + "?detalle=1"
              }
              target="_blank"
              rel="noopener"
            >
              Acta detallada
            </a>
            {!preliminar && (
              <CorreoDocumento
                client={client}
                clase={act.tipo === "ingreso" ? "acta_ingreso" : "acta_salida"}
                referencia={visit.id}
              />
            )}
            <p>
              {dateTime.format(new Date(act.registrada))} · {act.kilometraje} km
              {act.combustible && <> · Combustible {act.combustible}</>}
            </p>
            {act.revisada ? (
              observados.length ? (
                <ul className="erp-acta-resumen">
                  {observados.map(([clave, etiqueta]) => (
                    <li key={clave}>
                      {etiqueta}:{" "}
                      {etiquetaEstado[act.revisada?.items[clave] ?? ""]}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>
                  Revisión general: sin daños o faltantes marcados en la lista
                  de control.
                </p>
              )
            ) : preliminar ? (
              <p className="erp-muted">
                {autorizada
                  ? "El cliente ya autorizó la cotización: registra la revisión para emitir el acta de ingreso y firmarla."
                  : "Vehículo recibido para diagnóstico. El acta de ingreso se emite y firma cuando el cliente autorice la cotización."}
              </p>
            ) : (
              <p className="erp-muted">
                Acta registrada sin la revisión del vehículo.
              </p>
            )}
            {act.revisada?.danos !== undefined && (
              <div>
                <h3>Daños de carrocería ({act.revisada.danos.length})</h3>
                {act.revisada.danos.length ? (
                  <ol className="erp-acta-resumen">
                    {act.revisada.danos.map((d, i) => (
                      <li key={i}>{describirDano(d)}</li>
                    ))}
                  </ol>
                ) : (
                  <p>Sin daños registrados en el mapa.</p>
                )}
              </div>
            )}
            {act.revisada?.detalle && <p>{act.revisada.detalle}</p>}
            {act.revisada?.objetos && (
              <p>Objetos en el vehículo: {act.revisada.objetos}</p>
            )}
            {act.firmante_nombre && (
              <p>
                {act.tipo === "ingreso" ? "Entregó" : "Recibió"}:{" "}
                {act.firmante_nombre}
                {act.firmante_documento && <> ({act.firmante_documento})</>}
                {act.firmante_calidad && (
                  <> · {etiquetaCalidad[act.firmante_calidad]}</>
                )}
              </p>
            )}
            {act.conforme !== null && (
              <p>
                {act.conforme
                  ? "El cliente recibió conforme."
                  : "El cliente recibió con observaciones."}
                {act.observacion_cliente && <> {act.observacion_cliente}</>}
              </p>
            )}
            {act.observaciones && <p>{act.observaciones}</p>}
            <FirmasActa
              client={client}
              visita={visit.id}
              tipo={act.tipo as "ingreso" | "salida"}
              firmanteNombre={act.firmante_nombre}
              rol={profile.rol}
              firmable={!preliminar}
            />
            {["admin", "vendedor", "caja"].includes(profile.rol) &&
              (act.tipo === "ingreso" || act.tipo === "salida") && (
                <VersionesFirmaActa
                  client={client}
                  visita={visit.id}
                  tipo={act.tipo}
                  admin={profile.rol === "admin"}
                />
              )}
            {puedeActas && !act.revisada && (!preliminar || autorizada) && (
              <Desplegable
                etiqueta={
                  preliminar
                    ? "Emitir acta de ingreso"
                    : "Completar revisión del acta"
                }
                etiquetaAbierta="Cancelar"
              >
                <FormularioActa
                  accion={completarActa}
                  tipo={act.tipo as "ingreso" | "salida"}
                  modo="completar"
                  ocultos={{ visita: visit.id, tipo: act.tipo }}
                  inicial={{
                    ...(act.tipo === "salida" ? inicialSalida : {}),
                    combustible: act.combustible,
                  }}
                  boton={
                    preliminar ? "Emitir acta de ingreso" : "Guardar revisión"
                  }
                  adicionales={adicionales}
                />
              </Desplegable>
            )}
          </section>
        );
      })}
      <EvidenciasVisita
        client={client}
        visita={visit.id}
        vehiculo={visit.vehiculo_id}
        estado={state}
        rol={profile.rol}
      />
      {quotes.data && (
        <section className="erp-panel erp-card">
          <h2>Cotización</h2>
          <a
            className="underline"
            href={"/sistema/documento/cotizacion/" + visit.id}
          >
            Ver / imprimir cotización PDF
          </a>
          <a
            className="underline"
            href={"/sistema/documento/cotizacion/" + visit.id + "?descargar=1"}
          >
            Descargar PDF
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
      <PanelOrden
        client={client}
        profile={profile}
        visita={visit}
        inicialSalida={inicialSalida}
        adicionales={adicionales}
      />
      {puedeCorregir &&
        ["ingresado", "cotizado", "aprobado"].includes(state) &&
        orders.data?.estado !== "cancelado" && (
          <RetirarSinTrabajo
            visita={visit.id}
            kilometraje={visit.kilometraje}
            inicial={inicialSalida}
            adicionales={adicionales}
          />
        )}
      {entrega?.autorizacion && (
        <p className="erp-notice" role="status">
          Entrega autorizada por {entrega.autorizacion.autorizada_por} el{" "}
          {dateTime.format(new Date(entrega.autorizacion.autorizada))}
          {entrega.autorizacion.saldo > 0 && (
            <> con saldo de {sol.format(entrega.autorizacion.saldo)}</>
          )}
          : {entrega.autorizacion.motivo}
        </p>
      )}
      {state === "listo" && entrega && !entrega.habilitada && (
        <section className="erp-panel erp-card">
          <h2>Pendiente de cobro</h2>
          <p className="erp-notice" role="alert">
            {entrega.venta_id
              ? `Falta cobrar ${sol.format(entrega.saldo)} de ${sol.format(entrega.total)}. El vehículo se entrega cuando la venta esté pagada.`
              : "Para entregar el vehículo debe existir una venta pagada del servicio."}
          </p>
          <div className="erp-acciones-desplegables">
            {rolesRegistrarVenta.includes(profile.rol) &&
              (quotes.data || entrega.venta_id) && (
                <Link
                  className="btn btn-outline"
                  href={
                    entrega.venta_id
                      ? `/sistema/ventas/${entrega.venta_id}`
                      : `/sistema/ventas/nueva?visita=${visit.id}`
                  }
                >
                  {entrega.venta_id ? "Ver venta" : "Registrar venta"}
                </Link>
              )}
            {["admin", "caja"].includes(profile.rol) && entrega.venta_id && (
              <Link
                className="btn btn-outline"
                href={`/sistema/ventas?visita=${visit.id}`}
              >
                Registrar cobro
              </Link>
            )}
            {profile.rol === "admin" && <AutorizarEntrega visita={visit.id} />}
          </div>
        </section>
      )}
      {state === "listo" && puedeActas && !entrega && (
        <p role="alert" className="erp-notice">
          No se pudo verificar si la entrega está habilitada. Actualiza antes de
          registrar la salida.
        </p>
      )}
      {state === "listo" && puedeActas && entrega?.habilitada === true && (
        <section className="erp-panel erp-card">
          <h2>Acta de salida y conformidad</h2>
          <p className="erp-muted text-sm">
            Revisa el vehículo con el cliente antes de entregarlo. Luego imprime
            el acta para que la firmen ambas partes.
          </p>
          <FormularioActa
            accion={registrarSalida}
            tipo="salida"
            ocultos={{ id: visit.id }}
            inicial={{ ...inicialSalida, kilometraje: visit.kilometraje }}
            kilometrajeMinimo={visit.kilometraje}
            boton="Generar acta de salida y conformidad"
            adicionales={adicionales}
            evidencia={{
              vehiculo: visit.vehiculo_id,
              obligatorias: false,
              comparar: fotosIngreso,
            }}
            mantenimiento={{ propuesta }}
          />
        </section>
      )}
      {siguiente &&
        puedeActas &&
        // PT-23.1: «listo» solo sale del control de calidad aprobado.
        state !== "en_proceso" &&
        orders.data?.estado !== "cancelado" && (
          <section className="erp-panel erp-card">
            <form action={advance} className="erp-form erp-fields">
              <input type="hidden" name="id" value={visit.id} />
              <input type="hidden" name="estado" value={siguiente.estado} />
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
                    <textarea
                      name="instrucciones"
                      defaultValue={instrucciones}
                      required
                      maxLength={1000}
                    />
                    <span className="erp-muted text-sm">
                      Revisa las instrucciones con base en la cotización
                      aprobada.
                    </span>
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
              <button className="btn">{siguiente.etiqueta}</button>
            </form>
          </section>
        )}
    </>
  );
}
