import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
import { consultarPendientes } from "@/lib/sistema/pendientes";

const prioridades = [
  { titulo: "Urgente", tono: "bloqueo" },
  { titulo: "Esta semana", tono: "aviso" },
  { titulo: "Cuando puedas", tono: "ok" },
] as const;

/** PT-36.1: una sola lista con lo que falta resolver, según el rol. */
export default async function Pendientes() {
  const { client, profile } = await requireAccess();
  if (profile.rol === "mecanico") notFound();
  const { pendientes, fallas } = await consultarPendientes(client, profile.rol);
  return (
    <>
      <header className="erp-section-header">
        <div>
          <p className="erp-label">OPERACIÓN</p>
          <h1>Por hacer</h1>
          <p className="erp-muted">
            Lo que falta resolver hoy, con lo urgente primero.
          </p>
        </div>
      </header>
      {fallas.length > 0 && (
        <p className="erp-notice mb-5" role="alert">
          No se pudo revisar: {fallas.join(", ")}. Recarga la página.
        </p>
      )}
      {pendientes.length === 0 && fallas.length === 0 && (
        <section className="erp-panel erp-card">
          <h2>Todo al día</h2>
          <p>No hay nada pendiente para tu cuenta.</p>
        </section>
      )}
      {prioridades.map((p, i) => {
        const filas = pendientes.filter((x) => x.prioridad === i);
        return (
          filas.length > 0 && (
            <section key={p.titulo} className="erp-panel erp-card mb-5">
              <h2>{p.titulo}</h2>
              <ul className="erp-filas">
                {filas.map((f) => (
                  <li
                    key={f.titulo}
                    className="py-3 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <span className="erp-estado" data-tono={p.tono}>
                        {f.cantidad}
                      </span>{" "}
                      <strong>{f.titulo}</strong>
                      <p className="erp-muted text-sm">{f.detalle}</p>
                    </div>
                    <Link className="btn btn-outline" href={f.href}>
                      {f.accion}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )
        );
      })}
    </>
  );
}
