import Link from "next/link";
import { requireAccess } from "@/lib/sistema/auth";

export default async function Seguridad() {
  const { client } = await requireAccess(true);
  const audit = await client
    .from("auditoria")
    .select("id,tabla,operacion,fecha,despues")
    .order("fecha", { ascending: false })
    .limit(20);
  const date = new Intl.DateTimeFormat("es-PE", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Lima",
  });
  return (
    <>
      <p className="erp-label">SISTEMA</p>
      <h1>Seguridad y auditoría</h1>
      <nav className="erp-barra" aria-label="Opciones de seguridad">
        <Link className="btn" href="/sistema/configuracion/cuentas">
          Cuentas y accesos
        </Link>
        <Link className="btn btn-outline" href="/sistema/seguridad/permisos">
          Permisos por acción
        </Link>
      </nav>
      {audit.error && (
        <p role="alert" className="erp-notice">
          No se pudo consultar la actividad.
        </p>
      )}
      <section className="erp-panel erp-card">
        <h2>Actividad reciente</h2>
        {audit.data?.length ? (
          <ul>
            {audit.data.map((entry) => (
              <li key={entry.id}>
                {date.format(new Date(entry.fecha))} ·{" "}
                {entry.operacion === "DENEGADO"
                  ? `Acceso denegado: ${entry.despues?.descripcion ?? entry.despues?.accion} (${entry.despues?.rol})`
                  : entry.operacion === "CUENTA"
                    ? `Cuenta: ${entry.despues?.descripcion}`
                    : `${entry.tabla} · ${entry.operacion}`}
              </li>
            ))}
          </ul>
        ) : (
          <p>Sin cambios registrados.</p>
        )}
      </section>
    </>
  );
}
