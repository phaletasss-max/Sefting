import type { requireAccess } from "@/lib/sistema/auth";
import { dateTime } from "@/lib/sistema/taller";
import {
  esEstadoOrden,
  etiquetasOrden,
  puedeCancelarOrden,
  transicionesOrden,
} from "@/lib/sistema/orden-trabajo";
import type { InicialActa } from "../formulario-acta";
import {
  CambiarEstadoOrden,
  CancelarOrden,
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
}) {
  const { data: orden, error } = await client
    .from("ordenes_trabajo")
    .select(
      "id,codigo,estado,estado_desde,descripcion,motivo_ingreso,problemas_reportados,operador_id,garantia_dias,garantia_hasta,creada,finalizada,cancelada,motivo_cancelacion",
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
  const mecanicos = orden.operador_id
    ? await client.rpc("mecanicos_taller")
    : null;
  const responsable = Array.isArray(mecanicos?.data)
    ? (mecanicos.data as { id: string; nombre: string }[]).find(
        (m) => m.id === orden.operador_id,
      )?.nombre
    : null;
  const edita = ["admin", "vendedor"].includes(profile.rol);
  const abierta = !visita.salida;
  const transiciones = abierta
    ? transicionesOrden(orden.estado, profile.rol, {
        asignado: orden.operador_id === profile.id,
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
        {orden.garantia_hasta && (
          <div>
            <dt className="font-medium">Garantía</dt>
            <dd>
              {orden.garantia_dias} días, hasta el {orden.garantia_hasta}
            </dd>
          </div>
        )}
      </dl>
      <CambiarEstadoOrden
        visita={visita.id}
        orden={orden.id}
        transiciones={transiciones}
      />
      <div className="erp-acciones-desplegables mt-3">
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
      {edita && abierta && orden.estado === "cancelado" && (
        <RetirarVehiculoCancelado
          visita={visita.id}
          kilometraje={visita.kilometraje}
          inicialActa={inicialSalida}
        />
      )}
    </section>
  );
}
