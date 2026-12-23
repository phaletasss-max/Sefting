import { numeroVenta } from "@/lib/sistema/ventas";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
import { TablaColumnas } from "@/components/sistema/tabla-columnas";
import { consultarCxc } from "@/lib/sistema/cxc-consulta";
import { diaLima, filtrosCxc, parametrosCxc, tramos } from "@/lib/sistema/cxc";
import { sol, dateTime } from "@/lib/sistema/taller";

const porPagina = 25;

export default async function Cxc({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { client, profile } = await requireAccess();
  if (!["admin", "vendedor", "caja"].includes(profile.rol)) notFound();
  const f = filtrosCxc(await searchParams);
  const q = await consultarCxc(client, f);
  const url = (n: number) => {
    const p = parametrosCxc(f, n).toString();
    return "/sistema/cxc" + (p ? "?" + p : "");
  };
  const excel = parametrosCxc(f).toString();
  const hoy = diaLima(new Date());
  return (
    <>
      <p className="erp-label">FINANZAS</p>
      <h1>Cuentas por cobrar</h1>
      <Link className="underline" href="/sistema/ventas">
        Volver a ventas
      </Link>
      <p className="erp-muted">
        Ventas con saldo pendiente a la fecha de corte, por cliente y antigüedad
        desde la fecha de la venta (hora de Lima). Los adelantos ya aplicados
        descuentan el saldo; los adelantos por aplicar se muestran como saldo a
        favor del cliente.
      </p>
      <form method="get" className="erp-panel erp-card erp-form">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label>
            Vista
            <select name="vista" defaultValue={f.vista}>
              <option value="demo">General (todas las ventas)</option>
              <option value="ruc">RUC (aceptadas por SUNAT)</option>
            </select>
          </label>
          <label>
            Fecha de corte
            <input
              type="date"
              name="corte"
              max={hoy}
              defaultValue={f.corte || hoy}
            />
          </label>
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
        <div className="flex flex-wrap gap-2">
          <button className="btn">Filtrar</button>
          <Link href="/sistema/cxc" className="btn btn-outline">
            Limpiar
          </Link>
          <a
            className="btn btn-outline"
            href={"/sistema/cxc/excel" + (excel ? "?" + excel : "")}
          >
            Exportar a Excel
          </a>
          <a
            className="btn btn-outline"
            href={
              "/sistema/cxc/excel?" + (excel ? excel + "&" : "") + "formato=pdf"
            }
          >
            Resumen PDF
          </a>
        </div>
      </form>
      {q.estado !== "ok" ? (
        <p role="alert" className="erp-notice">
          {q.mensaje}
        </p>
      ) : (
        <>
          <section className="erp-panel erp-card">
            <h2>Saldo por cobrar al {q.reporte.corte}</h2>
            <p>
              Total{" "}
              {q.reporte.vista === "ruc"
                ? "fiscal (RUC)"
                : "de todas las ventas"}
              : <strong>{sol.format(q.reporte.total)}</strong> en{" "}
              {q.reporte.cantidad_total} ventas
            </p>
            <p>
              Con los filtros:{" "}
              <strong>{sol.format(q.reporte.total_filtrado)}</strong> en{" "}
              {q.reporte.cantidad} ventas
            </p>
            <dl className="grid gap-2 sm:grid-cols-4">
              {tramos.map((t, i) => (
                <div key={i}>
                  <dt>{t} días</dt>
                  <dd className="font-semibold">
                    {sol.format(q.reporte.saldos[i])}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
          <section className="erp-panel erp-card">
            <h2>Por cliente</h2>
            <TablaColumnas
              id="cxc-clientes"
              columnas={["Cliente", ...tramos, "Total", "Saldo a favor"]}
            >
              <div className="erp-table-wrap">
                <table className="erp-table">
                  <thead>
                    <tr>
                      <th>Cliente</th>
                      {tramos.map((t) => (
                        <th key={t}>{t}</th>
                      ))}
                      <th>Total</th>
                      <th>Saldo a favor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {q.reporte.clientes.map((c, i) => (
                      <tr key={c.cliente_id ?? "sin-" + i}>
                        <td>
                          {c.cliente_id ? (
                            <Link
                              className="underline"
                              href={
                                "/sistema/clientes/" +
                                c.cliente_id +
                                "/estado-cuenta"
                              }
                            >
                              {c.cliente}
                            </Link>
                          ) : (
                            c.cliente + " (sin cliente registrado)"
                          )}
                          <span className="erp-muted block text-sm">
                            {c.ventas} ventas
                            {c.documento ? " · " + c.documento : ""}
                          </span>
                        </td>
                        {c.tramos.map((v, j) => (
                          <td key={j}>{sol.format(v)}</td>
                        ))}
                        <td>
                          <strong>{sol.format(c.total)}</strong>
                        </td>
                        <td>
                          {c.saldo_favor ? sol.format(c.saldo_favor) : ""}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </TablaColumnas>
            {!q.reporte.clientes.length && (
              <p>No hay saldos pendientes para estos filtros.</p>
            )}
          </section>
          <section className="erp-panel erp-card">
            <h2>Ventas pendientes</h2>
            <p>
              {q.reporte.cantidad} ventas · Página {f.pagina} de{" "}
              {Math.max(1, Math.ceil(q.reporte.cantidad / porPagina))}
            </p>
            <TablaColumnas
              id="cxc-ventas"
              columnas={["Venta", "Cliente", "Fecha", "Días", "Total", "Saldo"]}
            >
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
                    {q.reporte.ventas.map((v) => (
                      <tr key={v.id}>
                        <td>
                          <Link
                            className="underline"
                            href={"/sistema/ventas/" + v.id}
                          >
                            {numeroVenta(v.numero)}
                          </Link>
                        </td>
                        <td>
                          {v.cliente} · {v.placa ?? "Mostrador"}
                        </td>
                        <td>{dateTime.format(new Date(v.registrada))}</td>
                        <td>{v.dias}</td>
                        <td>{sol.format(v.total)}</td>
                        <td>{sol.format(v.saldo)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </TablaColumnas>
            <nav className="flex gap-2" aria-label="Paginación">
              {f.pagina > 1 && <Link href={url(f.pagina - 1)}>Anterior</Link>}
              {f.pagina * porPagina < q.reporte.cantidad && (
                <Link href={url(f.pagina + 1)}>Siguiente</Link>
              )}
            </nav>
          </section>
        </>
      )}
    </>
  );
}
