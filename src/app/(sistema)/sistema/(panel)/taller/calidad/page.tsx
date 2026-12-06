import Link from "next/link";
import { requireAccess } from "@/lib/sistema/auth";
import { PuntoCalidad } from "../orden/formularios";

/** Plantilla de puntos del control de calidad (PT-23.1). Solo administración la edita. */
export default async function PuntosCalidad() {
  const { client } = await requireAccess(true);
  const { data, error } = await client
    .from("control_calidad_puntos")
    .select("id,descripcion,orden,activo")
    .order("orden")
    .order("descripcion");
  return (
    <>
      <Link href="/sistema/taller" className="underline">
        Taller y vehículos
      </Link>
      <h1>Puntos del control de calidad</h1>
      <p className="erp-muted">
        Quien controla revisa todos los puntos activos antes de dar por
        terminada una orden. Un punto que ya no se usa se desactiva; no se
        borra.
      </p>
      {error && (
        <p className="erp-notice" role="alert">
          No se pudieron consultar los puntos de control.
        </p>
      )}
      <section className="erp-panel erp-card">
        <h2>Agregar punto</h2>
        <PuntoCalidad />
      </section>
      {(data ?? []).map((p) => (
        <section className="erp-panel erp-card" key={p.id}>
          <h2>
            {p.descripcion}
            {!p.activo && " (inactivo)"}
          </h2>
          <PuntoCalidad punto={p} />
        </section>
      ))}
    </>
  );
}
