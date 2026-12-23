import { TablaDatos } from "@/components/sistema/tabla-datos";
import { requireAccess } from "@/lib/sistema/auth";
import {
  compararMeses,
  conceptos,
  periodosConsulta,
  variacion,
  type Concepto,
} from "@/lib/sistema/comparativo";
import { estadosFinancieros } from "@/lib/sistema/contabilidad";
import { nombrePeriodo } from "@/lib/sistema/regimen";
import { sol } from "@/lib/sistema/taller";
import { leerPeriodo, type Parametros } from "../datos";
import { EncabezadoContable, ErrorContable, FormularioPeriodo } from "../nav";

const porcentaje = (v: number | null) =>
  v === null ? "sin comparación" : `${v > 0 ? "+" : ""}${v} %`;

/** PT-35.2: ventas, costo, gastos y resultado de los últimos 12 meses. */
export default async function Comparativo({
  searchParams,
}: {
  searchParams: Parametros;
}) {
  const { client } = await requireAccess(true);
  const { periodo, actual } = await leerPeriodo(searchParams);
  const respuestas = await Promise.all(
    periodosConsulta(periodo).map((p) =>
      client.rpc("estados_financieros_erp", { p_periodo: p }),
    ),
  );
  const datos = respuestas.map((r) => estadosFinancieros.safeParse(r.data));
  const validos = datos.flatMap((d) => (d.success ? [d.data] : []));
  const meses =
    validos.length === datos.length ? compararMeses(periodo, validos) : null;
  const ultimo = meses?.at(-1),
    anterior = meses?.at(-2),
    hace12 = meses?.[0];
  const claves = Object.keys(conceptos) as Concepto[];
  return (
    <>
      <EncabezadoContable
        seccion="comparativo"
        titulo="Comparativo de 12 meses"
        descripcion={`Hasta ${nombrePeriodo(periodo)}, con los mismos importes de Estados financieros.`}
        periodo={periodo}
      >
        <FormularioPeriodo periodo={periodo} actual={actual} />
      </EncabezadoContable>
      {!meses || !ultimo || !anterior || !hace12 ? (
        <ErrorContable />
      ) : (
        <>
          <dl className="erp-kpis mb-5">
            {(["ventas", "costo", "gastos", "resultado"] as const).map((c) => (
              <div key={c} className="erp-panel erp-kpi">
                <dt>{conceptos[c]}</dt>
                <dd className="erp-kpi-valor">{sol.format(ultimo[c])}</dd>
                <dd className="erp-muted text-sm">
                  Mes anterior: {porcentaje(variacion(ultimo[c], anterior[c]))}
                </dd>
                <dd className="erp-muted text-sm">
                  Hace un año: {porcentaje(variacion(ultimo[c], hace12[c]))}
                </dd>
              </div>
            ))}
          </dl>
          <section className="erp-panel erp-card">
            <h2>Mes a mes</h2>
            <TablaDatos
              id="comparativo"
              titulo="Comparativo de 12 meses"
              archivo={`sefting-comparativo-${periodo}`}
              columnas={[
                { id: "mes", titulo: "Mes", ancho: 14 },
                ...claves.map((c) => ({
                  id: c,
                  titulo: conceptos[c],
                  tipo: "dinero" as const,
                  total: true,
                })),
              ]}
              filas={meses
                .slice(1)
                .map((m) => ({ ...m, mes: m.periodo }))
                .reverse()}
            />
          </section>
        </>
      )}
    </>
  );
}
