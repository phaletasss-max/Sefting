import { Desplegable } from "@/components/sistema/desplegable";
import { requireAccess } from "@/lib/sistema/auth";
import { sol } from "@/lib/sistema/taller";
import { guardarResultado } from "./resultados-actions";

type Cierre = {
  mes: string;
  ventas_netas: number;
  costo_ventas: number;
  gastos_operativos: number;
  resultado_operativo: number;
};

const mesLima = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Lima",
  year: "numeric",
  month: "2-digit",
});
const nombreMes = new Intl.DateTimeFormat("es-PE", {
  timeZone: "UTC",
  year: "numeric",
  month: "long",
});
const fechaMes = (mes: string) => new Date(`${mes}-01T00:00:00Z`);
const etiquetaMes = (mes: string) => nombreMes.format(fechaMes(mes));
const centimos = (importe: number) => Math.round(importe * 100);

export async function Resultados({
  mes,
  resultado,
}: {
  mes?: string;
  resultado?: string;
}) {
  const { client, profile } = await requireAccess();
  if (profile.rol !== "admin") return null;

  const mesActual = mesLima.format(new Date());
  const corte =
    typeof mes === "string" &&
    /^20\d{2}-(0[1-9]|1[0-2])$/.test(mes) &&
    mes <= mesActual
      ? mes
      : mesActual;
  const fechaAnterior = fechaMes(corte);
  fechaAnterior.setUTCMonth(fechaAnterior.getUTCMonth() - 1);
  const anterior = fechaAnterior.toISOString().slice(0, 7);
  const anio = corte.slice(0, 4);
  const inicioAnio = `${anio}-01`;
  const desde = anterior < inicioAnio ? anterior : inicioAnio;
  const { data, error } = await client
    .from("resultados_mensuales")
    .select(
      "mes,ventas_netas,costo_ventas,gastos_operativos,resultado_operativo",
    )
    .gte("mes", `${desde}-01`)
    .lte("mes", `${corte}-01`);

  const cierres = (data ?? []) as Cierre[];
  const actual = cierres.find((fila) => fila.mes === `${corte}-01`);
  const previo = cierres.find((fila) => fila.mes === `${anterior}-01`);
  const acumulados = cierres.filter((fila) => fila.mes >= `${inicioAnio}-01`);
  const mesesEsperados = Number(corte.slice(5));
  const total =
    acumulados.reduce(
      (suma, fila) => suma + centimos(fila.resultado_operativo),
      0,
    ) / 100;
  const diferencia =
    actual && previo
      ? (centimos(actual.resultado_operativo) -
          centimos(previo.resultado_operativo)) /
        100
      : undefined;
  const variacion =
    diferencia !== undefined && previo && previo.resultado_operativo > 0
      ? new Intl.NumberFormat("es-PE", {
          style: "percent",
          maximumFractionDigits: 1,
          signDisplay: "exceptZero",
        }).format(diferencia / previo.resultado_operativo)
      : null;
  const importe = (valor?: number) =>
    valor === undefined ? "Sin datos" : sol.format(valor);

  return (
    <section
      id="resultados"
      className="erp-panel erp-card mb-5"
      aria-labelledby="resultados-titulo"
    >
      <h2 id="resultados-titulo">Ganancias</h2>
      <p className="erp-muted">
        Resultado operativo en soles. Ventas netas menos costo de ventas y
        gastos operativos.
      </p>
      <form action="/sistema#resultados" className="erp-form mt-4">
        <label>
          Mes de consulta{" "}
          <input
            name="mes"
            type="month"
            min="2000-01"
            max={mesActual}
            defaultValue={corte}
            required
          />
        </label>
        <button className="btn btn-outline">Consultar</button>
      </form>
      {resultado === "guardado" && <p role="status">Resultado guardado.</p>}
      {resultado === "invalido" && (
        <p role="alert">Revisa el mes y los importes.</p>
      )}
      {resultado === "error" && (
        <p role="alert">No se pudo guardar el resultado.</p>
      )}
      {error ? (
        <p className="erp-notice" role="alert">
          No se pudieron consultar los resultados financieros.
        </p>
      ) : (
        <>
          <dl className="erp-grid mt-4">
            <div className="erp-panel erp-card">
              <dt>Ganancia mensual</dt>
              <dd className="text-2xl font-semibold">
                {importe(actual?.resultado_operativo)}
              </dd>
              <dd>{etiquetaMes(corte)}</dd>
            </div>
            <div className="erp-panel erp-card">
              <dt>Ganancia acumulada {anio}</dt>
              <dd className="text-2xl font-semibold">
                {importe(acumulados.length ? total : undefined)}
              </dd>
              <dd>
                {acumulados.length} de {mesesEsperados} meses registrados
              </dd>
            </div>
            <div className="erp-panel erp-card">
              <dt>Variación frente al mes anterior</dt>
              <dd className="text-2xl font-semibold">
                {diferencia !== undefined && diferencia > 0 ? "+" : ""}
                {importe(diferencia)}
                {variacion && ` (${variacion})`}
              </dd>
              <dd>
                {etiquetaMes(anterior)} · {importe(previo?.resultado_operativo)}
              </dd>
            </div>
          </dl>
          <Desplegable
            key={corte}
            etiqueta="Registrar o actualizar resultado del mes"
          >
            <form action={guardarResultado} className="erp-form erp-fields">
              <input type="hidden" name="mes" value={corte} />
              <label>
                Ventas netas sin IGV{" "}
                <input
                  name="ventas_netas"
                  defaultValue={actual?.ventas_netas}
                  type="number"
                  min="0"
                  max="999999999999.99"
                  step="0.01"
                  required
                />
              </label>
              <label>
                Costo de ventas{" "}
                <input
                  name="costo_ventas"
                  defaultValue={actual?.costo_ventas}
                  type="number"
                  min="0"
                  max="999999999999.99"
                  step="0.01"
                  required
                />
              </label>
              <label>
                Gastos operativos{" "}
                <input
                  name="gastos_operativos"
                  defaultValue={actual?.gastos_operativos}
                  type="number"
                  min="0"
                  max="999999999999.99"
                  step="0.01"
                  required
                />
              </label>
              <button className="btn">Guardar resultado</button>
            </form>
          </Desplegable>
        </>
      )}
    </section>
  );
}
