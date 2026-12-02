import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { labels, states } from "@/lib/sistema/taller";
import { ResumenMensual } from "./resumen";

async function VisitasPorEstado() {
  const { client } = await requireAccess();
  const totals = await Promise.all(
    states.map((estado) =>
      client
        .from("visitas")
        .select("id", { count: "exact", head: true })
        .eq("estado", estado),
    ),
  );
  return (
    <section className="erp-panel erp-card">
      <h2>Visitas por estado actual</h2>
      <p className="erp-muted">Incluye visitas de todos los meses.</p>
      {totals.some(({ error }) => error) && (
        <p className="erp-notice" role="alert">
          No se pudo consultar el total de uno o más estados.
        </p>
      )}
      <dl className="erp-report-facts">
        {states.map((state, index) => (
          <div key={state}>
            <dt>{labels[state]}</dt>
            <dd>
              {totals[index].count?.toLocaleString("es-PE") ?? "Sin datos"}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export default async function Reports({
  searchParams,
}: {
  searchParams: Promise<{ mes?: string }>;
}) {
  const { profile } = await requireAccess();
  if (profile.rol === "mecanico") notFound();
  const { mes } = await searchParams;
  const filtro = z
    .string()
    .regex(/^[1-9][0-9]{3}-(0[1-9]|1[0-2])$/)
    .safeParse(mes);

  return (
    <>
      <header className="erp-section-header">
        <div>
          <h1>Reportes del ERP</h1>
          <p className="erp-muted">
            Consulta la evolución mensual en horario de Lima.
          </p>
        </div>
        <Link href="/sistema/taller#tablero" className="btn btn-outline">
          Ver tablero del taller
        </Link>
      </header>
      {mes && !filtro.success && (
        <p className="erp-notice" role="alert">
          Mes inválido. Se muestra el periodo actual.
        </p>
      )}
      <Suspense fallback={<p role="status">Cargando reporte mensual…</p>}>
        <ResumenMensual mes={filtro.data} detallado />
      </Suspense>
      <Suspense fallback={<p role="status">Cargando estados del taller…</p>}>
        <VisitasPorEstado />
      </Suspense>
    </>
  );
}
