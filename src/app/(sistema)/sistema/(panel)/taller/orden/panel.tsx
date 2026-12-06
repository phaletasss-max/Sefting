import type { requireAccess } from "@/lib/sistema/auth";
import type { PuntoAdicional } from "@/lib/sistema/actas";
import { dateTime } from "@/lib/sistema/taller";
import {
  esEstadoOrden,
  etiquetasOrden,
  fechaLocalLima,
  puedeCancelarOrden,
  transicionesOrden,
} from "@/lib/sistema/orden-trabajo";
import type { InicialActa } from "../formulario-acta";
import { PiezasRetiradas } from "./piezas";
import { RepuestosOrden } from "./repuestos";
import { TareasOrden } from "./tareas";
import {
  AsignarOrden,
  CambiarEstadoOrden,
  CancelarOrden,
  ControlCalidad,
  EditarIngresoOrden,
  RetirarVehiculoCancelado,
} from "./formularios";

type Acceso = Awaited<ReturnType<typeof requireAccess>>;

/** Orden de trabajo de una visita: número, estado, motivo de ingreso, instrucciones y responsable. */
export async function PanelOrden({
  client,
  profile,
  visita,
  inicialSalida = {},
  adicionales,
}: {
  client: Acceso["client"];
  profile: Acceso["profile"];
  visita: {
    id: string;
    salida: string | null;
    estado: string;
    kilometraje: number;
  };
  inicialSalida?: InicialActa;
  adicionales: PuntoAdicional[];
}) {
  const { data: orden, error } = await client
    .from("ordenes_trabajo")
    .select(
      "id,codigo,estado,estado_desde,descripcion,motivo_ingreso,problemas_reportados,operador_id,garantia_dias,garantia_hasta,creada,finalizada,cancelada,motivo_cancelacion,bahia_id,fecha_prometida",
    )
    .eq("visita_id", visita.id)
    .maybeSingle();
  if (error)
    return (
      <p className="erp-notice" role="alert">
        No se pudo consultar la orden de trabajo.
      </p>
    );
  if (!orden) return null;
  const edita = ["admin", "vendedor"].includes(profile.rol);
  const abierta = !visita.salida;
  const [mecanicosQ, asignadosQ, bahiasQ, ocupadasQ, puntosQ, controlesQ] =
    await Promise.all([
      client.rpc("mecanicos_taller"),
      client
        .from("ot_mecanicos")
        .select("mecanico_id,responsable")
        .eq("orden_id", orden.id)
        .is("retirado", null),
      client
        .from("bahias")
        .select("id,nombre")
        .eq("activo", true)
        .order("orden")
        .order("nombre"),
      client
        .from("ordenes_trabajo")
        .select("id,codigo,placa,bahia_id,visita:visitas!inner(salida)")
        .not("bahia_id", "is", null)
        .is("visita.salida", null)
        .limit(200),
      client
        .from("control_calidad_puntos")
        .select("id,descripcion")
        .eq("activo", true)
        .order("orden")
        .order("descripcion"),
      client
        .from("ot_controles_calidad")
        .select("id,resultado,firmante_nombre,registrado,observacion,items")
        .eq("orden_id", orden.id)
        .order("registrado", { ascending: false })
        .limit(1),
    ]);
  const ultimoControl = controlesQ.data?.[0];
  const observados = Array.isArray(ultimoControl?.items)
    ? (
        ultimoControl.items as {
          descripcion: string;
          ok: boolean;
          nota: string | null;
        }[]
      )
        .filter((i) => !i.ok)
        .map((i) => `${i.descripcion}: ${i.nota ?? ""}`)
    : [];
  const controla =
    edita &&
    abierta &&
    visita.estado === "en_proceso" &&
    ["en_reparacion", "control_calidad"].includes(orden.estado);
  const mecanicos = Array.isArray(mecanicosQ.data)
    ? (mecanicosQ.data as { id: string; nombre: string }[])
    : [];
  const nombre = (id: string) =>
    mecanicos.find((m) => m.id === id)?.nombre ?? "Mecánico inactivo";
  const asignados = asignadosQ.data ?? [];
  const responsable = orden.operador_id ? nombre(orden.operador_id) : null;
  const ayudantes = asignados
    .filter((a) => !a.responsable)
    .map((a) => nombre(a.mecanico_id));
  const bahias = (bahiasQ.data ?? []).map((b) => ({
    ...b,
    ocupada:
      (ocupadasQ.data ?? [])
        .filter((o) => o.bahia_id === b.id && o.id !== orden.id)
        .map((o) => `${o.codigo} (${o.placa})`)
        .join(", ") || null,
  }));
  const bahiaActual = bahias.find((b) => b.id === orden.bahia_id)?.nombre;
  const vencida =
    !!orden.fecha_prometida &&
    !["terminado", "entregado", "cancelado"].includes(orden.estado) &&
    new Date(orden.fecha_prometida) < new Date();
  const transiciones = abierta
    ? transicionesOrden(orden.estado, profile.rol, {
        asignado: asignados.some((a) => a.mecanico_id === profile.id),
        enProceso: visita.estado === "en_proceso",
      })
    : [];
  return (
    <section className="erp-panel erp-card" id="orden-trabajo">
      <h2>Orden de trabajo {orden.codigo}</h2>
      <p>
        <strong>
          {esEstadoOrden(orden.estado)
            ? etiquetasOrden[orden.estado]
            : orden.estado}
        </strong>{" "}
        <span className="erp-muted text-sm">
          desde el {dateTime.format(new Date(orden.estado_desde))}
        </span>
      </p>
      <p className="erp-muted text-sm">
        Abierta el {dateTime.format(new Date(orden.creada))}
        {orden.finalizada && (
          <> · Terminada el {dateTime.format(new Date(orden.finalizada))}</>
        )}
      </p>
      {orden.cancelada && (
        <p className="erp-notice" role="status">
          Orden cancelada el {dateTime.format(new Date(orden.cancelada))}:{" "}
          {orden.motivo_cancelacion}
        </p>
      )}
      <a
        className="btn btn-outline"
        href={"/sistema/documento/orden/" + visita.id}
        target="_blank"
        rel="noopener"
      >
        Ver / imprimir orden PDF
      </a>
      <dl className="mt-3 space-y-2">
        <div>
          <dt className="font-medium">Motivo de ingreso</dt>
          <dd>{orden.motivo_ingreso ?? "Sin registrar"}</dd>
        </div>
        {orden.problemas_reportados && (
          <div>
            <dt className="font-medium">Problemas que reporta el cliente</dt>
            <dd className="whitespace-pre-line">
              {orden.problemas_reportados}
            </dd>
          </div>
        )}
        <div>
          <dt className="font-medium">Instrucciones de trabajo</dt>
          <dd className="whitespace-pre-line">
            {orden.descripcion ||
              "Se registran al asignar el mecánico responsable."}
          </dd>
        </div>
        {responsable && (
          <div>
            <dt className="font-medium">Responsable</dt>
            <dd>{responsable}</dd>
          </div>
        )}
        {ayudantes.length > 0 && (
          <div>
            <dt className="font-medium">Mecánicos de apoyo</dt>
            <dd>{ayudantes.join(", ")}</dd>
          </div>
        )}
        <div>
          <dt className="font-medium">Bahía o ubicación</dt>
          <dd>{bahiaActual ?? "Sin asignar"}</dd>
        </div>
        <div>
          <dt className="font-medium">Fecha prometida</dt>
          <dd>
            {orden.fecha_prometida
              ? dateTime.format(new Date(orden.fecha_prometida))
              : "Sin fecha"}
            {vencida && (
              <strong className="erp-notice ml-2" role="status">
                Vencida
              </strong>
            )}
          </dd>
        </div>
        {orden.garantia_hasta && (
          <div>
            <dt className="font-medium">Garantía</dt>
            <dd>
              {orden.garantia_dias} días, hasta el {orden.garantia_hasta}
            </dd>
          </div>
        )}
      </dl>
      {ultimoControl && (
        <p className="erp-muted text-sm" role="status">
          Último control de calidad:{" "}
          <strong>
            {ultimoControl.resultado === "aprobado" ? "aprobado" : "observado"}
          </strong>{" "}
          por {ultimoControl.firmante_nombre} el{" "}
          {dateTime.format(new Date(ultimoControl.registrado))}
          {observados.length > 0 && <> · Corregir: {observados.join("; ")}</>}
        </p>
      )}
      <CambiarEstadoOrden
        visita={visita.id}
        orden={orden.id}
        transiciones={transiciones}
      />
      <div className="erp-acciones-desplegables mt-3">
        {controla && (puntosQ.data ?? []).length > 0 && (
          <ControlCalidad
            visita={visita.id}
            orden={orden.id}
            puntos={puntosQ.data ?? []}
          />
        )}
        {edita && abierta && orden.estado !== "cancelado" && (
          <AsignarOrden
            visita={visita.id}
            orden={orden.id}
            mecanicos={mecanicos}
            asignados={asignados.map((a) => a.mecanico_id)}
            responsable={orden.operador_id}
            bahias={bahias}
            bahia={orden.bahia_id}
            fechaPrometida={fechaLocalLima(orden.fecha_prometida)}
          />
        )}
        {edita && abierta && (
          <EditarIngresoOrden
            visita={visita.id}
            orden={orden.id}
            motivo={orden.motivo_ingreso}
            problemas={orden.problemas_reportados}
          />
        )}
        {abierta && puedeCancelarOrden(orden.estado, profile.rol) && (
          <CancelarOrden visita={visita.id} orden={orden.id} />
        )}
      </div>
      <TareasOrden
        client={client}
        profile={profile}
        visita={visita.id}
        orden={orden.id}
        abierta={abierta && !["terminado", "cancelado"].includes(orden.estado)}
        mecanicos={mecanicos.filter(
          (m) =>
            m.id === orden.operador_id ||
            asignados.some((a) => a.mecanico_id === m.id),
        )}
      />
      <RepuestosOrden
        client={client}
        profile={profile}
        visita={visita.id}
        orden={orden.id}
        abierta={abierta && !["entregado", "cancelado"].includes(orden.estado)}
        devuelve={orden.estado !== "entregado"}
        asignado={
          orden.operador_id === profile.id ||
          asignados.some((a) => a.mecanico_id === profile.id)
        }
      />
      <PiezasRetiradas
        client={client}
        profile={profile}
        visita={visita.id}
        orden={orden.id}
        abierta={abierta && orden.estado !== "cancelado"}
      />
      {edita && abierta && orden.estado === "cancelado" && (
        <RetirarVehiculoCancelado
          visita={visita.id}
          kilometraje={visita.kilometraje}
          inicialActa={inicialSalida}
          adicionales={adicionales}
        />
      )}
    </section>
  );
}
