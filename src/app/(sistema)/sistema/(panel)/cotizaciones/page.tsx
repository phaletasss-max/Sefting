import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
import { dateTime, sol } from "@/lib/sistema/taller";

export default async function Quotes() {
  const { client, profile } = await requireAccess();
  if (profile.rol === "mecanico") notFound();
  const result = await client
    .from("cotizaciones")
    .select("id,visita_id,descripcion,creada,total")
    .order("creada", { ascending: false })
    .limit(60);
  return (
    <>
      <p className="erp-label">TALLER</p>
      <h1>Cotizaciones de servicio</h1>
      <p className="erp-muted">
        Cada cotización se registra desde una visita del vehículo.
      </p>
      {result.error && (
        <p role="alert" className="erp-notice">
          No se pudieron consultar las cotizaciones.
        </p>
      )}
      <section className="erp-panel erp-card">
        {result.data?.length ? (
          <ul className="space-y-4">
            {result.data.map((q) => (
              <li key={q.id}>
                <Link
                  className="underline font-semibold"
                  href={"/sistema/taller/visita/" + q.visita_id}
                >
                  {q.descripcion}
                </Link>
                <p>
                  {dateTime.format(new Date(q.creada))} · {sol.format(q.total)}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p>Sin cotizaciones registradas.</p>
        )}
      </section>
    </>
  );
}
