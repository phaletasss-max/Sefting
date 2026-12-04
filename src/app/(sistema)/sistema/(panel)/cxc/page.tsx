import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
import { consultarCxc } from "@/lib/sistema/cxc-consulta";
import { filtrosCxc, tramos } from "@/lib/sistema/cxc";
import { sol, dateTime } from "@/lib/sistema/taller";
export default async function Cxc({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { client, profile } = await requireAccess();
  if (!["admin", "vendedor", "caja"].includes(profile.rol)) notFound();
  const f = filtrosCxc(await searchParams),
    q = await consultarCxc(client, f);
  const params = new URLSearchParams({
    buscar: f.buscar,
    ...(f.tramo === null ? {} : { tramo: String(f.tramo) }),
  });
  const url = (n: number) =>
    "/sistema/cxc?" +
    new URLSearchParams({ ...Object.fromEntries(params), pagina: String(n) });
  return (
    <>
      <p className="erp-label">FINANZAS</p>
      <h1>Cuentas por cobrar</h1>
      <Link className="underline" href="/sistema/ventas">
        Volver a ventas
      </Link>
      <p className="erp-muted">
        Saldos de ventas registradas en PEN, antigüedad desde la fecha de venta
        en Lima (no vencimiento contractual). Excluye anuladas, anticipos sin
        integrar y ajustes fiscales independientes. No autoriza ventas a
        crédito.
      </p>
      <form method="get" className="erp-panel erp-card erp-form">
        <div className="grid gap-3 sm:grid-cols-2">
          <label>
            Cliente, documento, placa o venta
            <input name="buscar" defaultValue={f.buscar} maxLength={80} />
          </label>
          <label>
            Antigüedad
            <select
              name="tramo"
              defaultValue={f.tramo === null ? "" : String(f.tramo)}
            >
              <option value="">Todas</option>
              {tramos.map((t, i) => (
                <option key={i} value={i}>
                  {t} días
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex gap-2">
          <button className="btn">Filtrar</button>
          <Link href="/sistema/cxc" className="btn btn-outline">
            Limpiar
          </Link>
        </div>
      </form>
      {q.estado !== "ok" ? (
        <p role="alert" className="erp-notice">
          {q.estado === "limite"
            ? "Más de 500 ventas pendientes: se necesita agregación en base de datos. No se muestran totales parciales."
            : "No se pudo verificar el reporte. Intenta actualizar."}
        </p>
      ) : (
        <>
          <section className="erp-panel erp-card">
            <h2>Saldo por cobrar</h2>
            <p>
              Total sin filtros:{" "}
              <strong>{sol.format(q.reporte.total / 100)}</strong>
            </p>
            <p>
              Saldo filtrado:{" "}
              <strong>{sol.format(q.reporte.totalFiltrado / 100)}</strong> ·
              Corte {q.hoy}
            </p>
            <dl className="grid gap-2 sm:grid-cols-4">
              {tramos.map((t, i) => (
                <div key={i}>
                  <dt>{t} días</dt>
                  <dd className="font-semibold">
                    {sol.format(q.reporte.saldos[i] / 100)}
                  </dd>
                </div>
              ))}
            </dl>
            <a
              className="btn btn-outline"
              href={"/sistema/cxc/excel?" + params}
            >
              Descargar Excel filtrado
            </a>
          </section>
          <section className="erp-panel erp-card">
            <h2>Consolidado por cliente</h2>
            <p className="erp-muted">
              Identidad por registro de cliente; ventas sin vínculo quedan
              separadas. Nombre histórico de la venta.
            </p>
            <div className="erp-table-wrap">
              <table className="erp-table">
                <thead>
                  <tr>
                    <th>Cliente</th>
                    {tramos.map((t) => (
                      <th key={t}>{t}</th>
                    ))}
                    <th>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {q.reporte.clientes.map((c, i) => (
                    <tr key={c.clienteId ?? i}>
                      <td>
                        {c.clienteId ? (
                          <Link
                            className="underline"
                            href={
                              "/sistema/clientes/" +
                              c.clienteId +
                              "/estado-cuenta"
                            }
                          >
                            {c.cliente}
                          </Link>
                        ) : (
                          c.cliente + " (sin vínculo)"
                        )}
                      </td>
                      {c.tramos.map((v, i) => (
                        <td key={i}>{sol.format(v / 100)}</td>
                      ))}
                      <td>{sol.format(c.total / 100)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section className="erp-panel erp-card">
            <h2>Ventas pendientes</h2>
            <p>
              {q.reporte.filtradas.length} ventas · Página {f.pagina}
            </p>
            <div className="erp-table-wrap">
              <table className="erp-table">
                <thead>
                  <tr>
                    <th>Venta</th>
                    <th>Cliente</th>
                    <th>Fecha</th>
                    <th>Días</th>
                    <th>Total</th>
                    <th>Saldo</th>
                  </tr>
                </thead>
                <tbody>
                  {q.reporte.filtradas
                    .slice((f.pagina - 1) * 25, f.pagina * 25)
                    .map((v) => (
                      <tr key={v.id}>
                        <td>
                          <Link
                            className="underline"
                            href={"/sistema/ventas/" + v.id}
                          >
                            NV-{v.numero}
                          </Link>
                        </td>
                        <td>
                          {v.cliente} · {v.placa ?? "Mostrador"}
                        </td>
                        <td>{dateTime.format(new Date(v.registrada))}</td>
                        <td>{v.dias}</td>
                        <td>{sol.format(v.total)}</td>
                        <td>{sol.format(v.centimos / 100)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            {!q.reporte.filtradas.length && (
              <p>No hay ventas pendientes para estos filtros.</p>
            )}
            <nav className="flex gap-2" aria-label="Paginación">
              {f.pagina > 1 && <Link href={url(f.pagina - 1)}>Anterior</Link>}
              {f.pagina * 25 < q.reporte.filtradas.length && (
                <Link href={url(f.pagina + 1)}>Siguiente</Link>
              )}
            </nav>
          </section>
        </>
      )}
    </>
  );
}
