import type { requireAccess } from "@/lib/sistema/auth";
import { etiquetasTarea, textoMinutos } from "@/lib/sistema/orden-trabajo";
import {
  AgregarTarea,
  AnularTarea,
  EditarTarea,
  type Servicio,
} from "./tareas-formularios";

type Acceso = Awaited<ReturnType<typeof requireAccess>>;

/** Tareas de la orden con su tiempo estándar (PT-22.1). */
export async function TareasOrden({
  client,
  profile,
  visita,
  orden,
  abierta,
  mecanicos,
}: {
  client: Acceso["client"];
  profile: Acceso["profile"];
  visita: string;
  orden: string;
  abierta: boolean;
  mecanicos: { id: string; nombre: string }[];
}) {
  const supervisa = ["admin", "vendedor"].includes(profile.rol);
  const [tareasQ, serviciosQ] = await Promise.all([
    client
      .from("ot_tareas")
      .select(
        "id,descripcion,mecanico_id,minutos_estandar,estado,motivo_anulacion",
      )
      .eq("orden_id", orden)
      .order("creada"),
    supervisa && abierta
      ? client.rpc("servicios_tiempo_estandar_erp")
      : Promise.resolve({ data: [] as Servicio[] }),
  ]);
  const tareas = tareasQ.data ?? [];
  const servicios = (
    Array.isArray(serviciosQ.data) ? serviciosQ.data : []
  ) as Servicio[];
  const nombre = (id: string | null) =>
    id
      ? (mecanicos.find((m) => m.id === id)?.nombre ?? "Mecánico inactivo")
      : "Sin asignar";
  const estimado = tareas
    .filter((t) => t.estado !== "anulada")
    .reduce((s, t) => s + t.minutos_estandar, 0);
  return (
    <div className="mt-4">
      <h3 className="font-semibold">Tareas</h3>
      {tareasQ.error && (
        <p className="erp-notice" role="alert">
          No se pudieron consultar las tareas.
        </p>
      )}
      {!tareas.length && !tareasQ.error && (
        <p className="erp-muted text-sm">Sin tareas registradas.</p>
      )}
      <ul className="space-y-1">
        {tareas.map((t) => (
          <li
            key={t.id}
            className={t.estado === "anulada" ? "erp-muted" : undefined}
          >
            {t.estado === "anulada" ? (
              <s>{t.descripcion}</s>
            ) : (
              <strong>{t.descripcion}</strong>
            )}{" "}
            · {textoMinutos(t.minutos_estandar)} estándar ·{" "}
            {nombre(t.mecanico_id)} ·{" "}
            {etiquetasTarea[t.estado as keyof typeof etiquetasTarea] ??
              t.estado}
            {t.estado === "anulada" && <> · {t.motivo_anulacion}</>}
            {supervisa &&
              abierta &&
              ["pendiente", "en_curso"].includes(t.estado) && (
                <span className="erp-acciones-desplegables ml-2">
                  <EditarTarea
                    visita={visita}
                    tarea={t.id}
                    mecanico={t.mecanico_id}
                    minutos={t.minutos_estandar}
                    mecanicos={mecanicos}
                  />
                  <AnularTarea visita={visita} tarea={t.id} />
                </span>
              )}
          </li>
        ))}
      </ul>
      {estimado > 0 && (
        <p className="erp-muted text-sm">
          Tiempo estimado total: {textoMinutos(estimado)}
        </p>
      )}
      {supervisa && abierta && (
        <AgregarTarea
          visita={visita}
          orden={orden}
          servicios={servicios}
          mecanicos={mecanicos}
        />
      )}
    </div>
  );
}
