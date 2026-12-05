import type { requireAccess } from "@/lib/sistema/auth";
import { dateTime } from "@/lib/sistema/taller";
import { EditarIngresoOrden } from "./formularios";

type Acceso = Awaited<ReturnType<typeof requireAccess>>;

/** Orden de trabajo de una visita: número, motivo de ingreso, instrucciones y responsable. */
export async function PanelOrden({
  client,
  profile,
  visita,
}: {
  client: Acceso["client"];
  profile: Acceso["profile"];
  visita: { id: string; salida: string | null };
}) {
  const { data: orden, error } = await client
    .from("ordenes_trabajo")
    .select(
      "id,codigo,descripcion,motivo_ingreso,problemas_reportados,operador_id,garantia_dias,garantia_hasta,creada,finalizada",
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
  return (
    <section className="erp-panel erp-card" id="orden-trabajo">
      <h2>Orden de trabajo {orden.codigo}</h2>
      <p className="erp-muted text-sm">
        Abierta el {dateTime.format(new Date(orden.creada))}
        {orden.finalizada && (
          <> · Terminada el {dateTime.format(new Date(orden.finalizada))}</>
        )}
      </p>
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
      {edita && !visita.salida && (
        <EditarIngresoOrden
          visita={visita.id}
          orden={orden.id}
          motivo={orden.motivo_ingreso}
          problemas={orden.problemas_reportados}
        />
      )}
    </section>
  );
}
