import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import {
  estadosRevision,
  etiquetaCalidad,
  puntosRevision,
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
import { describirDano } from "@/lib/sistema/danos-vehiculo";
import { completarActa } from "./actions";
import type { PropuestaMantenimiento } from "@/lib/sistema/mantenimiento-propuesta";
import { EvidenciasVisita, FirmasActa } from "./evidencias";
import {
  AutorizarEntrega,
  EditarCotizacion,
  RetirarSinTrabajo,
} from "./correcciones";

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

const etiquetaEstado = Object.fromEntries(estadosRevision) as Record<
  string,
  string
>;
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
  const [
    result,
    acts,
    quotes,
    borradorCotizacion,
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
    client
      .from("resumen_cotizaciones_erp")
      .select("id,codigo")
      .eq("visita_id", id.data)
      .eq("estado", "borrador")
      .order("creada", { ascending: false })
      .order("id")
      .limit(1)
      .maybeSingle(),
    client
      .from("ordenes_trabajo")
      .select("id,descripcion,operador_id,garantia_hasta,creada,finalizada")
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
  const next = {
    ingresado: "cotizado",
    cotizado: "aprobado",
    aprobado: "en_proceso",
    en_proceso: "listo",
    listo: "entregado",
    entregado: null,
  }[state];
  const actions = {
    ingresado: "Registrar cotización global",
    cotizado: "Registrar aprobación",
    aprobado: "Asignar y generar orden",
    en_proceso: "Marcar listo",
    listo: "Generar acta de salida y conformidad",
    entregado: "",
  };
  const puedeCorregir =
    ["admin", "vendedor"].includes(profile.rol) &&
    !ventaVigente.error &&
    !ventaVigente.data;
  const puedeActas = ["admin", "vendedor"].includes(profile.rol);
  // Lo que falta para entregar: venta registrada y cobrada, o autorización del administrador.
  const entrega =
    state === "listo" || state === "entregado"
      ? estadoEntrega.safeParse(
          (await client.rpc("estado_entrega_erp", { p_visita: visit.id })).data,
        ).data
      : undefined;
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
  const assigned = Array.isArray(workers.data)
    ? workers.data.find((worker) => worker.id === orders.data?.operador_id)
    : null;
  const dias = diasTaller(
    visit.ingreso,
    visit.salida ?? new Date().toISOString(),
  );
  const hitos = hitosTaller({
    ingreso: visit.ingreso,
    salida: visit.salida,
    cotizacion: quotes.data?.creada,
    orden: orders.data?.creada,
    finalizada: orders.data?.finalizada,
    venta: ventaVigente.data?.registrada,
    actas,
  });
  const parcial = !!(
    acts.error ||
    quotes.error ||
    orders.error ||
    ventaVigente.error
  );
  return (
    <>
      <Link
        className="underline"
        href={"/sistema/taller/vehiculo/" + visit.vehiculo_id}
      >
        Volver al vehículo
      </Link>
      <h1>Visita · {labels[state]}</h1>
      <p>
        {dateTime.format(new Date(visit.ingreso))} ·{" "}
        {dias === null ? "Estancia no verificable" : dias + " días calendario"}
      </p>
      <section className="erp-panel erp-card">
        <h2>Seguimiento del servicio</h2>
        <p className="erp-muted">
          Fechas de los registros existentes. No es una bitácora de auditoría ni
          acredita cuándo se aprobó la cotización.
        </p>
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
      <div className="flex flex-wrap gap-2">
        {puedeCorregir &&
          ["ingresado", "cotizado"].includes(state) &&
          !quotes.error &&
          !quotes.data?.rechazada && (
            <Link
              className="btn btn-outline"
              href={"/sistema/cotizaciones/nueva?visita=" + visit.id}
            >
              Nuevo borrador con líneas
            </Link>
          )}
        {borradorCotizacion.data && (
          <Link
            className="btn btn-outline"
            href={"/sistema/cotizaciones/" + borradorCotizacion.data.id}
          >
            Ver borrador {borradorCotizacion.data.codigo}
          </Link>
        )}
        {borradorCotizacion.error && (
          <p className="erp-notice" role="alert">
            No se pudo consultar el borrador de cotización.
          </p>
        )}
      </div>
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
        const titulo =
          act.tipo === "ingreso"
            ? "Acta de ingreso"
            : "Acta de salida y conformidad";
        const observados = act.revisada
          ? puntosRevision.filter(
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
            />
            {puedeActas && !act.revisada && (
              <Desplegable
                etiqueta="Completar revisión del acta"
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
                  boton="Guardar revisión"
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
      {orders.data && (
        <section className="erp-panel erp-card">
          <h2>Orden de trabajo</h2>
          <a
            className="underline"
            href={"/sistema/documento/orden/" + visit.id}
          >
            Descargar orden PDF
          </a>
          <p className="erp-muted">Referencia de orden: {orders.data.id}</p>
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
            inicial={inicialSalida}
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
              : "Registra la venta del servicio y su cobro antes de entregar el vehículo."}
          </p>
          <div className="erp-acciones-desplegables">
            {rolesRegistrarVenta.includes(profile.rol) && (
              <Link
                className="btn btn-outline"
                href={`/sistema/ventas/nueva?visita=${visit.id}`}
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
            evidencia={{
              vehiculo: visit.vehiculo_id,
              obligatorias: false,
              comparar: fotosIngreso,
            }}
            mantenimiento={{ propuesta }}
          />
        </section>
      )}
      {next && state !== "listo" && profile.rol !== "caja" && (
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
                  <textarea
                    name="instrucciones"
                    defaultValue={
                      !quotes.error && !quotes.data?.rechazada
                        ? (quotes.data?.descripcion ?? "")
                        : ""
                    }
                    required
                    maxLength={1000}
                  />
                  <span className="erp-muted text-sm">
                    Se recupera la descripción de la cotización registrada.
                    Revisa antes de asignar; no acredita ejecución.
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
            <button className="btn">{actions[state]}</button>
          </form>
        </section>
      )}
    </>
  );
}
