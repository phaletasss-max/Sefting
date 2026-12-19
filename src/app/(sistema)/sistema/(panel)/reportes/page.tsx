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
  const canRegisterVisit = ["admin", "vendedor"].includes(profile.rol);
  return (
    <>
      <header className="erp-section-header">
        <div>
          <p className="erp-label">GESTIÓN</p>
          <h1>Reporte del taller</h1>
          <p>Visitas registradas por estado.</p>
        </div>
        <nav className="erp-barra" aria-label="Otros reportes">
          <Link href="/sistema/taller#tablero" className="btn btn-outline">
            Ver tablero del taller
          </Link>
          {["admin", "caja"].includes(profile.rol) && (
            <Link
              href="/sistema/reportes/registros"
              className="btn btn-outline"
            >
              Registro de Ventas y de Compras
            </Link>
          )}
          {profile.rol === "admin" && (
            <Link href="/sistema/reportes/gerencia" className="btn">
              Reportes gerenciales de ventas
            </Link>
          )}
        </nav>
      </header>
      {unavailable && (
        <p className="erp-notice" role="alert">
          No se pudo consultar uno de los totales.
        </p>
      )}
      {empty && (
        <div className="erp-notice">
          <p>No hay visitas visibles para tu cuenta.</p>
          {canRegisterVisit && (
            <p>
              <Link href="/sistema/taller#vehiculos" className="underline">
                Buscar un vehículo para registrar su ingreso
              </Link>
              {" o "}
              <Link
                href="/sistema/taller?registro=1#registro-vehiculo"
                className="underline"
              >
                dar de alta un vehículo
              </Link>
              .
            </p>
          )}
        </div>
      )}
      <dl className="erp-kpis">
        {states.map((state, index) => (
          <div key={state} className="erp-panel erp-kpi">
            <dt>{labels[state]}</dt>
            <dd className="erp-kpi-valor">
              {totals[index].count?.toLocaleString("es-PE") ?? "Sin datos"}
            </dd>
          </div>
        ))}
      </dl>
      {profile.rol === "admin" && (
        <section className="erp-panel erp-card mt-5">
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
