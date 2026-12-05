import Link from "next/link";
import { requireAccess } from "@/lib/sistema/auth";
import { TiempoEstandar, type Servicio } from "../orden/tareas-formularios";

/** Tiempo estándar de cada servicio del catálogo (PT-22.1). Solo administración lo fija. */
export default async function TiemposEstandar() {
  const { client } = await requireAccess(true);
  const { data, error } = await client.rpc("servicios_tiempo_estandar_erp");
  const servicios = (Array.isArray(data) ? data : []) as (Servicio & {
    categoria: string;
  })[];
  return (
    <>
      <Link href="/sistema/taller" className="underline">
        Taller y vehículos
      </Link>
      <h1>Tiempos estándar de servicios</h1>
      <p className="erp-muted">
        Minutos que debería tomar cada servicio. Al agregar una tarea con un
        servicio se copia este tiempo, y el reporte de productividad compara las
        horas reales contra él.
      </p>
      {error && (
        <p className="erp-notice" role="alert">
          No se pudieron consultar los servicios.
        </p>
      )}
      {!error && !servicios.length && (
        <p className="erp-muted">No hay servicios activos en el catálogo.</p>
      )}
      <ul className="space-y-3">
        {servicios.map((s) => (
          <li key={s.id} className="erp-panel erp-card">
            <strong>{s.nombre}</strong>{" "}
            <span className="erp-muted text-sm">
              {s.categoria}
              {!s.minutos && " · sin tiempo estándar"}
            </span>
            <TiempoEstandar servicio={s} />
          </li>
        ))}
      </ul>
    </>
  );
}
