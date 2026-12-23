import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
import { centroReportes } from "@/lib/sistema/centro-reportes";
import { diaLima } from "@/lib/sistema/cxc";
import {
  nombrePeriodo,
  periodoActualLima,
  periodoElegido,
} from "@/lib/sistema/regimen";
import { labels, states } from "@/lib/sistema/taller";

/** PT-35.1: todos los reportes en un solo lugar, con un solo selector de mes. */
export default async function Reports({
  searchParams,
}: {
  searchParams: Promise<{ periodo?: string | string[] }>;
}) {
  const { client, profile } = await requireAccess();
  if (profile.rol === "mecanico") notFound();
  const pedido = (await searchParams).periodo;
  const actual = periodoActualLima();
  const periodo = periodoElegido(
    typeof pedido === "string" ? pedido : undefined,
    actual,
  );
  const totals = await Promise.all(
    states.map((estado) =>
      client
        .from("visitas")
        .select("id", { count: "exact", head: true })
        .eq("estado", estado),
    ),
  );
  const unavailable = totals.some((total) => total.error);
  const admin = profile.rol === "admin";
  const cuentas = admin
    ? await client.from("cuentas_contables").select("codigo").limit(1)
    : null;
  const grupos = centroReportes(
    periodo,
    profile.rol,
    diaLima(new Date()),
    !["PGRST205", "42P01"].includes(cuentas?.error?.code ?? ""),
  );
  return (
    <>
      <header className="erp-section-header">
        <div>
          <p className="erp-label">GESTIÓN</p>
          <h1>Reportes</h1>
          <p className="erp-muted">
            Elige el mes y descarga. Mes elegido: {nombrePeriodo(periodo)}.
          </p>
        </div>
        <form className="erp-form erp-inline-form" method="get">
          <label>
            Mes{" "}
            <input
              key={periodo}
              type="month"
              name="periodo"
              defaultValue={periodo}
              min="2000-01"
              max={actual}
              required
            />
          </label>
          <button className="btn btn-outline">Ver</button>
        </form>
      </header>
      {admin && (
        <p className="erp-notice mb-5">
          Los reportes también pueden llegar solos por correo.{" "}
          <Link className="underline" href="/sistema/reportes/programados">
            Programar envíos
          </Link>
        </p>
      )}
      {grupos.map((g) => (
        <section key={g.titulo} className="erp-panel erp-card mb-5">
          <h2>{g.titulo}</h2>
          <p className="erp-muted text-sm">{g.nota}</p>
          <ul className="erp-filas">
            {g.reportes.map((r) => (
              <li
                key={r.titulo}
                className="py-3 flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  {r.ruta ? (
                    <Link className="underline" href={r.ruta}>
                      <strong>{r.titulo}</strong>
                    </Link>
                  ) : (
                    <strong>{r.titulo}</strong>
                  )}
                  <p className="erp-muted text-sm">{r.detalle}</p>
                </div>
                <div className="erp-barra">
                  {r.formatos.map((f) => (
                    <a
                      key={f.nombre}
                      className="btn btn-outline"
                      href={f.href}
                      aria-label={`Descargar ${r.titulo} en ${f.nombre}`}
                      download
                    >
                      {f.nombre}
                    </a>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <section className="erp-panel erp-card mb-5">
        <div className="erp-barra justify-between">
          <h2>Taller ahora</h2>
          <Link href="/sistema/taller#tablero" className="btn btn-outline">
            Ver tablero
          </Link>
        </div>
        {unavailable && (
          <p className="erp-notice" role="alert">
            No se pudo consultar uno de los totales.
          </p>
        )}
        <dl className="erp-kpis mt-4">
          {states.map((state, index) => (
            <div key={state} className="erp-panel erp-kpi">
              <dt>{labels[state]}</dt>
              <dd className="erp-kpi-valor">
                {totals[index].count?.toLocaleString("es-PE") ?? "Sin datos"}
              </dd>
            </div>
          ))}
        </dl>
      </section>
      {admin && (
        <section className="erp-panel erp-card">
          <h2>Inventario mensual · revisión 12.1 y 13.1</h2>
          <p>
            Excel de revisión para contabilidad, no apto para envío al PLE.
            Selecciona un mes cerrado.
          </p>
          <form
            action="/sistema/reportes/inventario-revision/exportar"
            method="get"
            className="erp-form"
          >
            <label>
              Periodo <input type="month" name="mes" required />
            </label>
            <button className="btn">Descargar Excel de revisión</button>
          </form>
        </section>
      )}
    </>
  );
}
