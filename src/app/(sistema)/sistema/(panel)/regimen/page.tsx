import Link from "next/link";
import { z } from "zod";
import { Desplegable, FilaEditable } from "@/components/sistema/desplegable";
import { requireAccess } from "@/lib/sistema/auth";
import { anioActualLima } from "@/lib/sistema/dashboard";
import {
  clavesParametro,
  filaHistorial,
  filaParametro,
  nombreRegimen,
  periodoActualLima,
  unidadesParametro,
} from "@/lib/sistema/regimen";
import { dateTime } from "@/lib/sistema/taller";
import {
  FormularioAnularRegimen,
  FormularioCambioRegimen,
  FormularioConfirmarParametro,
  FormularioParametro,
  FormularioRetirarParametro,
} from "./formularios";

const numero = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 2 });
const fecha = (texto: string) =>
  new Intl.DateTimeFormat("es-PE", { timeZone: "UTC" }).format(
    new Date(`${texto.slice(0, 10)}T00:00:00Z`),
  );
const mes = (texto: string) =>
  new Intl.DateTimeFormat("es-PE", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${texto.slice(0, 10)}T00:00:00Z`));

export default async function RegimenTributario({
  searchParams,
}: {
  searchParams: Promise<{ anio?: string }>;
}) {
  const { client } = await requireAccess(true);
  const actual = anioActualLima();
  const anio = z.coerce
    .number()
    .int()
    .min(2000)
    .max(actual + 1)
    .catch(actual)
    .parse((await searchParams).anio);
  const periodo = periodoActualLima();
  const hoy = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
  }).format(new Date());

  const [historial, parametros, vigente] = await Promise.all([
    client
      .from("regimen_empresa_historial")
      .select("id,desde,regimen,motivo,registrado,anulado,motivo_anulacion")
      .order("desde", { ascending: false })
      .order("registrado", { ascending: false })
      .limit(200),
    client
      .from("parametros_tributarios")
      .select(
        "id,anio,regimen,clave,valor,unidad,fuente,fecha_fuente,registrado,confirmado_contador,confirmado,reemplazado,motivo_baja",
      )
      .eq("anio", anio)
      .order("registrado", { ascending: false })
      .limit(200),
    client.rpc("regimen_periodo_erp", { p_periodo: periodo }),
  ]);
  const filas = z.array(filaHistorial).safeParse(historial.data);
  const params = z.array(filaParametro).safeParse(parametros.data);
  const regimenVigente = z
    .object({ vigente: z.string().nullable() })
    .safeParse(vigente.data);
  const vigentes = params.success
    ? params.data.filter((p) => !p.reemplazado)
    : [];
  const anteriores = params.success
    ? params.data.filter((p) => p.reemplazado)
    : [];
  const pendientes = vigentes.filter((p) => !p.confirmado).length;

  return (
    <>
      <header className="erp-section-header">
        <div>
          <p className="erp-label">SISTEMA</p>
          <h1>Régimen tributario</h1>
          <p className="erp-muted">
            Qué régimen rige en cada periodo y los valores del año que usa el
            sistema. Los topes y la UIT los carga administración y se usan solo
            cuando el contador los confirma.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link
            className="btn btn-outline"
            href="/sistema/regimen/obligaciones"
          >
            Obligaciones del régimen
          </Link>
          <Link className="btn btn-outline" href="/sistema/reportes/registros">
            Registro de Ventas y de Compras
          </Link>
        </div>
      </header>

      <section className="erp-panel erp-card">
        <h2>Régimen vigente</h2>
        {regimenVigente.success ? (
          <p className="text-2xl font-semibold">
            {nombreRegimen(regimenVigente.data.vigente)}
          </p>
        ) : (
          <p role="alert" className="erp-notice">
            No se pudo consultar el régimen. Revisa en Diagnóstico que las
            migraciones estén aplicadas.
          </p>
        )}
        <Desplegable
          panel
          etiqueta="Registrar cambio de régimen"
          etiquetaAbierta="Cancelar"
        >
          <p className="erp-muted text-sm">
            El cambio rige desde el primer día del mes elegido. Los reportes de
            meses anteriores siguen usando el régimen de su periodo.
          </p>
          <FormularioCambioRegimen mesActual={periodo} />
        </Desplegable>
      </section>

      <section className="erp-panel erp-card">
        <h2>Historial del régimen</h2>
        {!filas.success ? (
          <p role="alert">No se pudo cargar el historial.</p>
        ) : filas.data.length === 0 ? (
          <p>
            Aún no hay régimen registrado. Registra el régimen vigente y, si
            corresponde, el de periodos anteriores.
          </p>
        ) : (
          <div className="erp-filas">
            {filas.data.map((fila) =>
              fila.anulado ? (
                <p key={fila.id} className="erp-muted">
                  <s>
                    Desde {mes(fila.desde)} · {nombreRegimen(fila.regimen)}
                  </s>{" "}
                  · anulado el {dateTime.format(new Date(fila.anulado))}:{" "}
                  {fila.motivo_anulacion}
                </p>
              ) : (
                <FilaEditable
                  key={fila.id}
                  etiqueta="Anular"
                  etiquetaAbierta="Cancelar"
                  datos={
                    <>
                      <strong>
                        Desde {mes(fila.desde)} · {nombreRegimen(fila.regimen)}
                      </strong>
                      <span className="erp-muted text-sm">
                        {" "}
                        · {fila.motivo} · registrado el{" "}
                        {dateTime.format(new Date(fila.registrado))}
                      </span>
                    </>
                  }
                >
                  <FormularioAnularRegimen id={fila.id} />
                </FilaEditable>
              ),
            )}
          </div>
        )}
      </section>

      <section className="erp-panel erp-card">
        <header className="erp-section-header">
          <div>
            <h2>Parámetros de {anio}</h2>
            <p className="erp-muted text-sm">
              {pendientes
                ? `${pendientes} valor(es) pendientes de confirmar por el contador: no se usan hasta confirmarlos.`
                : "Valores con su fuente. Un tope en UIT se convierte con la UIT confirmada del mismo año."}
            </p>
          </div>
          <nav className="erp-segmentado" aria-label="Año de los parámetros">
            {[actual + 1, actual, actual - 1, actual - 2].map((valor) => (
              <Link
                key={valor}
                href={
                  valor === actual
                    ? "/sistema/regimen"
                    : `/sistema/regimen?anio=${valor}`
                }
                aria-current={valor === anio ? "page" : undefined}
              >
                {valor}
              </Link>
            ))}
          </nav>
        </header>
        {!params.success ? (
          <p role="alert">No se pudieron cargar los parámetros.</p>
        ) : vigentes.length === 0 ? (
          <p>
            Sin parámetros para {anio}. Carga la UIT y los topes que indique el
            contador.
          </p>
        ) : (
          <div className="erp-filas">
            {vigentes.map((p) => (
              <FilaEditable
                key={p.id}
                etiqueta={p.confirmado ? "Retirar" : "Confirmar o retirar"}
                etiquetaAbierta="Cerrar"
                datos={
                  <>
                    <strong>
                      {clavesParametro[p.clave]}
                      {p.regimen && ` · ${nombreRegimen(p.regimen)}`}:{" "}
                      {numero.format(p.valor)}{" "}
                      {unidadesParametro[p.unidad].toLowerCase()}
                    </strong>{" "}
                    <span
                      className="erp-status"
                      data-active={p.confirmado ? "true" : undefined}
                    >
                      {p.confirmado
                        ? `Confirmado por ${p.confirmado_contador}`
                        : "Pendiente del contador"}
                    </span>
                    <br />
                    <span className="erp-muted text-sm">
                      Fuente: {p.fuente} ({fecha(p.fecha_fuente)})
                    </span>
                  </>
                }
              >
                {!p.confirmado && <FormularioConfirmarParametro id={p.id} />}
                <FormularioRetirarParametro id={p.id} />
              </FilaEditable>
            ))}
          </div>
        )}
        <Desplegable
          panel
          etiqueta={`Cargar o cambiar un valor de ${anio}`}
          etiquetaAbierta="Cancelar"
        >
          <p className="erp-muted text-sm">
            Si el parámetro ya existe, el valor anterior queda como reemplazado
            y el nuevo espera la confirmación del contador.
          </p>
          <FormularioParametro anio={anio} hoy={hoy} />
        </Desplegable>
        {anteriores.length > 0 && (
          <details className="mt-4">
            <summary>
              Valores reemplazados o retirados ({anteriores.length})
            </summary>
            <ul className="space-y-2 mt-2">
              {anteriores.map((p) => (
                <li key={p.id} className="erp-muted text-sm">
                  {clavesParametro[p.clave]}
                  {p.regimen && ` · ${nombreRegimen(p.regimen)}`}:{" "}
                  {numero.format(p.valor)}{" "}
                  {unidadesParametro[p.unidad].toLowerCase()} · {p.motivo_baja}{" "}
                  el {dateTime.format(new Date(p.reemplazado as string))}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>
    </>
  );
}
