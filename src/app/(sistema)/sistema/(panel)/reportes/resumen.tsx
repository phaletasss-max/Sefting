import Link from "next/link";
import { CarFront, ClipboardList, ReceiptText, Wallet } from "lucide-react";
import { requireAccess } from "@/lib/sistema/auth";
import { sol } from "@/lib/sistema/taller";

type Mes = {
  mes: string;
  ingresos: number;
  entregas: number;
  cotizaciones_nuevas: number;
  borradores: number;
  cotizaciones_historicas: number;
  ventas_historicas: number;
  ventas_anuladas: number;
  importe_historico: number;
};

const nombreMes = new Intl.DateTimeFormat("es-PE", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const mesCorto = new Intl.DateTimeFormat("es-PE", {
  month: "short",
  timeZone: "UTC",
});
const fechaMes = (value: string) => new Date(value + "T00:00:00Z");
const entero = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 0 });

export async function ResumenMensual({
  mes,
  detallado = false,
}: {
  mes?: string;
  detallado?: boolean;
}) {
  const { client, profile } = await requireAccess();
  if (profile.rol === "mecanico") return null;
  const { data, error } = await client.rpc(
    "resumen_mensual_erp",
    mes ? { p_mes: mes + "-01" } : {},
  );
  const meses = (data ?? []) as Mes[];
  const actual = meses.at(-1);
  if (error || !actual) {
    return (
      <p className="erp-notice" role="alert">
        No se pudo consultar el resumen mensual.
      </p>
    );
  }
  const anterior = meses.at(-2);
  const ultimoConHistorial = [...meses]
    .reverse()
    .find(
      (fila) =>
        fila.cotizaciones_historicas ||
        fila.ventas_historicas ||
        fila.ventas_anuladas,
    );
  const mesActual = actual.mes.slice(0, 7);
  const tarjetas = [
    {
      titulo: "Ingresos al taller",
      valor: entero.format(actual.ingresos),
      detalle: entero.format(actual.entregas) + " entregas en el mes",
      icono: CarFront,
      ruta: "/sistema/taller",
    },
    {
      titulo: "Cotizaciones del ERP",
      valor: entero.format(actual.cotizaciones_nuevas),
      detalle: entero.format(actual.borradores) + " en borrador actualmente",
      icono: ClipboardList,
      ruta: "/sistema/cotizaciones",
    },
    {
      titulo: "Cotizaciones importadas",
      valor: entero.format(actual.cotizaciones_historicas),
      detalle: "Registradas en el sistema anterior",
      icono: ReceiptText,
      ruta: "/sistema/historial-erp",
    },
    {
      titulo: "Importe histórico vendido",
      valor: sol.format(actual.importe_historico),
      detalle: entero.format(actual.ventas_historicas) + " ventas sin anular",
      icono: Wallet,
      ruta: "/sistema/historial-erp",
    },
  ];
  const maximo = Math.max(...meses.map((fila) => fila.importe_historico), 1);

  return (
    <section className="erp-monthly" aria-label="Resumen mensual">
      <div className="erp-monthly-heading">
        <div>
          <h2 className="capitalize">
            {nombreMes.format(fechaMes(actual.mes))}
          </h2>
          <p className="erp-muted">Actividad del taller y ventas importadas</p>
        </div>
        {detallado ? (
          <form action="/sistema/reportes" className="erp-month-filter">
            <label>
              Mes{" "}
              <input
                type="month"
                name="mes"
                defaultValue={mesActual}
                required
              />
            </label>
            <button className="btn btn-outline">Consultar</button>
          </form>
        ) : (
          <Link
            className="btn btn-outline"
            href={"/sistema/reportes?mes=" + mesActual}
          >
            Ver reportes
          </Link>
        )}
      </div>

      {ultimoConHistorial &&
        ultimoConHistorial.mes !== actual.mes &&
        !actual.cotizaciones_historicas &&
        !actual.ventas_historicas &&
        !actual.ventas_anuladas && (
          <p className="erp-muted">
            El histórico importado no tiene registros en este mes.{" "}
            <Link
              className="underline"
              href={
                "/sistema/reportes?mes=" + ultimoConHistorial.mes.slice(0, 7)
              }
            >
              Ver {nombreMes.format(fechaMes(ultimoConHistorial.mes))}
            </Link>
          </p>
        )}
      <div className="erp-kpi-grid">
        {tarjetas.map(({ titulo, valor, detalle, icono: Icono, ruta }) => (
          <Link href={ruta} key={titulo} className="erp-panel erp-kpi">
            <span className="erp-feature-icon">
              <Icono size={18} aria-hidden="true" />
            </span>
            <h3>{titulo}</h3>
            <strong>{valor}</strong>
            <p className="erp-muted">{detalle}</p>
          </Link>
        ))}
      </div>

      <div className="erp-report-grid">
        <section className="erp-panel erp-card">
          <h3>Ventas históricas por mes</h3>
          <p className="erp-muted">
            Importes en soles. Se excluyen las ventas anuladas.
          </p>
          <ol className="erp-bars">
            {meses.map((fila) => (
              <li key={fila.mes} data-selected={fila.mes === actual.mes}>
                <span title={nombreMes.format(fechaMes(fila.mes))}>
                  {mesCorto.format(fechaMes(fila.mes))}
                </span>
                <span className="erp-bar-track" aria-hidden="true">
                  <span
                    style={{
                      width: (fila.importe_historico / maximo) * 100 + "%",
                    }}
                  />
                </span>
                <strong>{sol.format(fila.importe_historico)}</strong>
              </li>
            ))}
          </ol>
        </section>
        <section className="erp-panel erp-card">
          <h3>Indicadores de ventas importadas</h3>
          <dl className="erp-report-facts">
            <div>
              <dt>Ticket promedio</dt>
              <dd>
                {actual.ventas_historicas
                  ? sol.format(
                      actual.importe_historico / actual.ventas_historicas,
                    )
                  : "Sin ventas"}
              </dd>
            </div>
            <div>
              <dt>Ventas anuladas</dt>
              <dd>{entero.format(actual.ventas_anuladas)}</dd>
            </div>
            <div>
              <dt>Importe del mes anterior</dt>
              <dd>{sol.format(anterior?.importe_historico ?? 0)}</dd>
            </div>
          </dl>
          <p className="erp-muted">
            Totales de documentos del ERP anterior. Los cobros y márgenes
            requieren conciliar pagos y costos.
          </p>
        </section>
      </div>

      {detallado && (
        <section className="erp-panel erp-card">
          <h3>Detalle de los últimos seis meses</h3>
          <div className="erp-table-wrap">
            <table className="erp-table">
              <thead>
                <tr>
                  <th scope="col">Mes</th>
                  <th scope="col">Ingresos</th>
                  <th scope="col">Entregas</th>
                  <th scope="col">Cotizaciones nuevas</th>
                  <th scope="col">Cotizaciones importadas</th>
                  <th scope="col">Ventas importadas sin anular</th>
                  <th scope="col">Importe histórico</th>
                </tr>
              </thead>
              <tbody>
                {[...meses].reverse().map((fila) => (
                  <tr key={fila.mes}>
                    <th scope="row" className="capitalize">
                      {nombreMes.format(fechaMes(fila.mes))}
                    </th>
                    <td>{entero.format(fila.ingresos)}</td>
                    <td>{entero.format(fila.entregas)}</td>
                    <td>{entero.format(fila.cotizaciones_nuevas)}</td>
                    <td>{entero.format(fila.cotizaciones_historicas)}</td>
                    <td>{entero.format(fila.ventas_historicas)}</td>
                    <td>{sol.format(fila.importe_historico)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </section>
  );
}
