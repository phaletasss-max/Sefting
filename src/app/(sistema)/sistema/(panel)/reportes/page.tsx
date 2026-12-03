import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
import { labels, states } from "@/lib/sistema/taller";

export default async function Reports() {
  const { client, profile } = await requireAccess();
  if (profile.rol === "mecanico") notFound();
  const totals = await Promise.all(
    states.map((estado) =>
      client
        .from("visitas")
        .select("id", { count: "exact", head: true })
        .eq("estado", estado),
    ),
  );
  const unavailable = totals.some((total) => total.error);
  const empty = !unavailable && totals.every((total) => total.count === 0);
  return (
    <>
      <p className="erp-label">GESTIÓN</p>
      <h1>Reporte del taller</h1>
      <p>Visitas registradas por estado.</p>
      {unavailable && (
        <p className="erp-notice" role="alert">
          No se pudo consultar uno de los totales.
        </p>
      )}
      {empty && (
        <p className="erp-notice">
          No hay visitas visibles para tu cuenta en este sistema. El reporte se
          actualiza cuando se registra o se importa una visita.
        </p>
      )}
      <div className="erp-grid">
        {states.map((state, index) => (
          <section key={state} className="erp-panel erp-card">
            <h2>{labels[state]}</h2>
            <p className="text-2xl font-semibold">
              {totals[index].count?.toLocaleString("es-PE") ?? "Sin datos"}
            </p>
          </section>
        ))}
      </div>
      <Link href="/sistema/taller#tablero" className="btn btn-outline mt-5">
        Ver tablero del taller
      </Link>
    </>
  );
}
