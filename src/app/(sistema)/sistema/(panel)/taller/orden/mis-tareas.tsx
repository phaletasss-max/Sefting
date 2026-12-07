import type { requireAccess } from "@/lib/sistema/auth";
import { Cronometro } from "./cronometro";
import { SincronizarCola } from "./cola-sin-conexion";

type Acceso = Awaited<ReturnType<typeof requireAccess>>;

type MiTarea = {
  id: string;
  visita_id: string;
  codigo: string;
  placa: string;
  descripcion: string;
  minutos_estandar: number;
  segundos_reales: number;
  activo_desde: string | null;
};

/** Tareas abiertas del mecánico con su cronómetro (PT-22.2), pensado para el celular. */
export async function MisTareas({
  client,
  usuario,
}: {
  client: Acceso["client"];
  usuario: string;
}) {
  const { data, error } = await client.rpc("mis_tareas_erp");
  const tareas = (Array.isArray(data) ? data : []) as MiTarea[];
  return (
    <section className="erp-panel erp-card" id="mis-tareas">
      <h2>Mis tareas</h2>
      <SincronizarCola usuario={usuario} />
      {error && (
        <p className="erp-notice" role="alert">
          No se pudieron consultar tus tareas.
        </p>
      )}
      {!error && !tareas.length && (
        <p className="erp-muted">No tienes tareas pendientes.</p>
      )}
      <ul className="space-y-4">
        {tareas.map((t) => (
          <li key={t.id}>
            <strong>{t.descripcion}</strong>
            <span className="erp-muted text-sm">
              {" "}
              · {t.codigo} · {t.placa}
            </span>
            <Cronometro
              key={`${t.id}-${t.segundos_reales}-${t.activo_desde}`}
              tarea={t.id}
              descripcion={t.descripcion}
              usuario={usuario}
              visita={t.visita_id}
              segundos={Number(t.segundos_reales)}
              activoDesde={t.activo_desde}
              minutosEstandar={t.minutos_estandar}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
