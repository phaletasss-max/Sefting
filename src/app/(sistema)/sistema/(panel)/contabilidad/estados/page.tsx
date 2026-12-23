import Link from "next/link";
import { requireAccess } from "@/lib/sistema/auth";
import {
  estadoResultados,
  estadosFinancieros,
  situacionFinanciera,
  type LineaEstado,
} from "@/lib/sistema/contabilidad";
import { nombrePeriodo } from "@/lib/sistema/regimen";
import { sol } from "@/lib/sistema/taller";
import { leerPeriodo, type Parametros } from "../datos";
import {
  EncabezadoContable,
  ErrorContable,
  EstadoPeriodo,
  FormularioPeriodo,
} from "../nav";
import { Imprimir } from "./imprimir";

function TablaEstado({
  titulo,
  columnas,
  lineas,
  periodo,
}: {
  titulo: string;
  columnas: string[];
  lineas: LineaEstado[];
  periodo: string;
}) {
  return (
    <div className="erp-table-wrap">
      <table className="erp-table">
        <caption className="sr-only">{titulo}</caption>
        <thead>
          <tr>
            <th scope="col">{titulo}</th>
            {columnas.map((c) => (
              <th key={c} scope="col" className="erp-num">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lineas.map((l, i) => (
            <tr key={i} data-nivel={l.nivel}>
              <th
                scope="row"
                className={l.nivel === "cuenta" ? "font-normal" : undefined}
              >
                {l.cuenta ? (
                  <Link
                    href={`/sistema/contabilidad/mayor?cuenta=${l.cuenta}&periodo=${periodo}`}
                  >
                    <span className="erp-muted">{l.cuenta}</span> {l.texto}
                  </Link>
                ) : (
                  l.texto
                )}
              </th>
              {l.valores.map((v, j) => (
                <td key={j} className="erp-num">
                  {sol.format(v)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function Estados({
  searchParams,
}: {
  searchParams: Parametros;
}) {
  const { client } = await requireAccess(true);
  const { periodo, actual } = await leerPeriodo(searchParams);
  const { data } = await client.rpc("estados_financieros_erp", {
    p_periodo: periodo,
  });
  const e = estadosFinancieros.safeParse(data);
  const s = e.success ? situacionFinanciera(e.data) : null;
  return (
    <>
      <EncabezadoContable
        seccion="estados"
        titulo="Estados financieros"
        descripcion={`Estado de resultados y de situación financiera a ${nombrePeriodo(periodo)}.`}
        periodo={periodo}
      >
        <FormularioPeriodo periodo={periodo} actual={actual} />
      </EncabezadoContable>
      {!e.success || !s ? (
        <ErrorContable />
      ) : (
        <>
          <div className="erp-barra mb-4">
            <EstadoPeriodo cerrado={e.data.cerrado} />
            <a
              className="btn btn-outline erp-no-imprimir"
              href={`/sistema/contabilidad/exportar?periodo=${periodo}`}
              download
            >
              Excel
            </a>
            <Imprimir />
          </div>
          {s.diferencia !== 0 && (
            <ErrorContable
              mensaje={`El activo y el pasivo más patrimonio difieren en ${sol.format(s.diferencia)}. Revisa los asientos descuadrados.`}
            />
          )}
          <section className="erp-panel erp-card mb-5">
            <h2>Estado de resultados</h2>
            <TablaEstado
              titulo="Concepto"
              columnas={["Mes", "Mes anterior", "Acumulado del año"]}
              lineas={estadoResultados(e.data)}
              periodo={periodo}
            />
          </section>
          <section className="erp-panel erp-card">
            <h2>Estado de situación financiera</h2>
            <div className="erp-dos-columnas mt-3">
              <TablaEstado
                titulo="Activo"
                columnas={["Saldo"]}
                lineas={s.activo}
                periodo={periodo}
              />
              <TablaEstado
                titulo="Pasivo y patrimonio"
                columnas={["Saldo"]}
                lineas={s.pasivoPatrimonio}
                periodo={periodo}
              />
            </div>
          </section>
          <p className="erp-muted text-sm mt-3 erp-no-imprimir">
            Preparado con las operaciones registradas en el sistema. El contador
            revisa los criterios y agrega planilla, depreciación e impuestos en
            Asientos manuales.
          </p>
        </>
      )}
    </>
  );
}
