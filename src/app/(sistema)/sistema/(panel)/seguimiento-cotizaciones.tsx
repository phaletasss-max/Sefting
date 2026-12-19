import Link from "next/link";
import type { requireAccess } from "@/lib/sistema/auth";
import { consultarSeguimiento } from "@/lib/sistema/consulta-seguimiento-cotizaciones";
import {
  calcularSeguimiento,
  filtrosSeguimiento,
} from "@/lib/sistema/seguimiento-cotizaciones";
export async function SeguimientoCotizaciones({
  client,
  anio,
  vista,
  mes,
  vendedor,
}: {
  client: Awaited<ReturnType<typeof requireAccess>>["client"];
  anio: number;
  vista: string;
  mes?: string;
  vendedor?: string;
}) {
  const f = filtrosSeguimiento(anio, mes, vendedor);
  const r = await consultarSeguimiento(client, f);
  const m = r ? calcularSeguimiento(r.filas, f.hoy) : null;
  const num = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 1 });
  const filtros = new URLSearchParams({
    anio: String(anio),
    mesCotizacion: String(f.mes),
    vendedorCotizacion: f.vendedor,
    vista,
  });
  return (
    <section id="seguimiento-cotizaciones" className="erp-panel erp-card">
      <h2>Seguimiento de cotizaciones</h2>
      <p className="erp-muted">
        Indicadores comerciales por mes de envío en Lima, con resultados
        registrados al día de consulta. Incluye cada versión enviada, incluso
        las reemplazadas; excluye presupuestos globales históricos. No depende
        de General/Declaración.
      </p>
      <form
        method="get"
        action="/sistema#seguimiento-cotizaciones"
        className="erp-form erp-fields"
      >
        <input type="hidden" name="anio" value={anio} />
        <input type="hidden" name="vista" value={vista} />
        <label>
          Mes de envío
          <select name="mesCotizacion" defaultValue={f.mes}>
            {Array.from({ length: 12 }, (_, i) => (
              <option key={i} value={i + 1}>
                {new Intl.DateTimeFormat("es-PE", {
                  month: "long",
                  timeZone: "UTC",
                }).format(new Date(Date.UTC(anio, i, 1)))}
              </option>
            ))}
          </select>
        </label>
        <label>
          Vendedor
          <select name="vendedorCotizacion" defaultValue={f.vendedor}>
            <option value="">Todos</option>
            {[...(r?.vendedores ?? new Map<string, string>())].map(
              ([id, nombre]) => (
                <option key={id} value={id}>
                  {nombre}
                </option>
              ),
            )}
            {f.vendedor && !r?.vendedores.has(f.vendedor) && (
              <option value={f.vendedor}>No disponible</option>
            )}
          </select>
        </label>
        <button className="btn">Consultar</button>
      </form>
      {m ? (
        <>
          <dl className="erp-kpis">
            <div className="erp-panel erp-kpi">
              <dt>Versiones enviadas</dt>
              <dd className="erp-kpi-valor">{m.enviadas}</dd>
              <dd className="erp-muted">{m.reemplazadas} reemplazadas</dd>
            </div>
            <div className="erp-panel erp-kpi">
              <dt>Tasa de aprobación</dt>
              <dd className="erp-kpi-valor">
                {m.tasa === null ? "—" : num.format(m.tasa * 100) + " %"}
              </dd>
              <dd className="erp-muted">
                {m.aprobadas} aprobadas o convertidas · {m.rechazadas}{" "}
                rechazadas
              </dd>
            </div>
            <div className="erp-panel erp-kpi">
              <dt>Respuesta promedio</dt>
              <dd className="erp-kpi-valor">
                {m.horasPromedio === null
                  ? "—"
                  : num.format(m.horasPromedio) + " h"}
              </dd>
              <dd className="erp-muted">
                {m.respuestas} respuestas con fecha verificable
              </dd>
            </div>
            <div className="erp-panel erp-kpi">
              <dt>Por vencer</dt>
              <dd className="erp-kpi-valor">{m.porVencer}</dd>
              <dd className="erp-muted">
                De este mes de envío, hoy y próximos 3 días
              </dd>
            </div>
          </dl>
          <div className="flex flex-wrap gap-2">
            <a
              className="btn btn-outline"
              href={"/sistema/dashboard/cotizaciones/exportar?" + filtros}
            >
              Exportar seguimiento Excel
            </a>
            <Link
              className="btn btn-outline"
              href={
                "/sistema/cotizaciones?porVencer=1" +
                (f.vendedor ? "&vendedor=" + f.vendedor : "")
              }
            >
              Consultar todos los próximos vencimientos
            </Link>
          </div>
        </>
      ) : (
        <p role="alert" className="erp-notice">
          Seguimiento no disponible: revisa las migraciones y vuelve a intentar.
          No se muestran resultados parciales (máximo 10 000 versiones por
          consulta).
        </p>
      )}
    </section>
  );
}
