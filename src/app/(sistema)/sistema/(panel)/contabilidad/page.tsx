import Link from "next/link";
import { Download } from "lucide-react";
import { requireAccess } from "@/lib/sistema/auth";
import {
  controlContable,
  estadoResultados,
  estadosFinancieros,
  librosPle,
  textosControl,
} from "@/lib/sistema/contabilidad";
import { nombrePeriodo } from "@/lib/sistema/regimen";
import { sol } from "@/lib/sistema/taller";
import { leerPeriodo, type Parametros } from "./datos";
import { CerrarPeriodo, ReabrirPeriodo } from "./formularios";
import {
  EncabezadoContable,
  ErrorContable,
  EstadoPeriodo,
  FormularioPeriodo,
} from "./nav";

const estados = {
  ok: "Correcto",
  aviso: "Revisar",
  bloqueo: "Pendiente",
} as const;

export default async function Contabilidad({
  searchParams,
}: {
  searchParams: Parametros;
}) {
  const { client } = await requireAccess(true);
  const { periodo, actual } = await leerPeriodo(searchParams);
  const [c, e] = await Promise.all([
    client.rpc("control_contable_erp", { p_periodo: periodo }),
    client.rpc("estados_financieros_erp", { p_periodo: periodo }),
  ]);
  const control = controlContable.safeParse(c.data);
  const financieros = estadosFinancieros.safeParse(e.data);
  const lineas = financieros.success ? estadoResultados(financieros.data) : [];
  const valor = (texto: string) =>
    lineas.find((l) => l.texto === texto)?.valores ?? [0, 0, 0];
  const disponible = financieros.success
    ? financieros.data.situacion
        .filter((s) => s.cuenta.startsWith("10"))
        .reduce((t, s) => t + s.saldo, 0)
    : 0;
  const bloqueos = control.success
    ? control.data.controles.filter((x) => x.estado === "bloqueo").length
    : 0;
  const exportar = `/sistema/contabilidad/exportar?periodo=${periodo}`;
  return (
    <>
      <EncabezadoContable
        seccion=""
        titulo="Contabilidad"
        descripcion="Los asientos se arman solos desde ventas, cobros, compras, pagos, caja, bancos e inventario."
        periodo={periodo}
      >
        <FormularioPeriodo periodo={periodo} actual={actual} />
      </EncabezadoContable>
      {!control.success || !financieros.success ? (
        <ErrorContable />
      ) : (
        <>
          <dl className="erp-kpis mb-5">
            {(
              [
                ["Ventas netas", valor("Ventas netas")],
                ["Utilidad bruta", valor("Utilidad bruta")],
                ["Resultado neto", valor("Resultado neto")],
              ] as const
            ).map(([titulo, v]) => (
              <div key={titulo} className="erp-panel erp-kpi">
                <dt>{titulo} del mes</dt>
                <dd className="erp-kpi-valor">{sol.format(v[0])}</dd>
                <dd className="erp-muted text-sm">
                  Mes anterior {sol.format(v[1])} · año {sol.format(v[2])}
                </dd>
              </div>
            ))}
            <div className="erp-panel erp-kpi">
              <dt>Caja y bancos</dt>
              <dd className="erp-kpi-valor">{sol.format(disponible)}</dd>
              <dd className="erp-muted text-sm">
                Saldo contable al cierre del mes
              </dd>
            </div>
          </dl>

          <section className="erp-panel erp-card" aria-labelledby="revision">
            <header className="erp-section-header">
              <h2 id="revision">Revisión de {nombrePeriodo(periodo)}</h2>
              <EstadoPeriodo cerrado={control.data.cerrado} />
            </header>
            <ul className="erp-controles">
              {control.data.controles.map((x) => {
                const t = textosControl[x.clave];
                return (
                  <li key={x.clave}>
                    <span>
                      <span className="erp-estado" data-tono={x.estado}>
                        {estados[x.estado]}
                      </span>
                    </span>
                    <div>
                      <strong>{t?.titulo ?? x.clave}</strong>
                      {x.estado !== "ok" && (
                        <p className="erp-muted text-sm">
                          {x.cantidad > 0 && `${x.cantidad} · `}
                          {x.importe !== 0 && `${sol.format(x.importe)} · `}
                          {t?.ayuda}
                        </p>
                      )}
                    </div>
                    {x.estado !== "ok" && t?.ruta && (
                      <Link
                        className="underline text-sm"
                        href={`${t.ruta}?periodo=${periodo}`}
                      >
                        Revisar
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
            {control.data.cerrado ? (
              control.data.ultimo_cerrado === periodo && (
                <ReabrirPeriodo periodo={periodo} />
              )
            ) : (
              <CerrarPeriodo periodo={periodo} bloqueos={bloqueos} />
            )}
          </section>

          <section
            className="erp-panel erp-card mt-5"
            aria-labelledby="descargas"
          >
            <h2 id="descargas">Para el contador</h2>
            <p className="erp-muted text-sm">
              Un solo Excel con balance de comprobación, estado de resultados,
              situación financiera, libro diario, Registro de Ventas y Registro
              de Compras.
            </p>
            <p className="mt-3">
              <a className="btn" href={exportar} download>
                <Download size={16} aria-hidden="true" />
                Descargar paquete del mes
              </a>
            </p>
            <h3 className="mt-5">Archivos de texto para el PLE</h3>
            {control.data.cerrado ? (
              <>
                <p className="erp-notice" role="note">
                  Borrador sin homologar: antes de presentarlo, el contador debe
                  validarlo en el programa PLE de SUNAT y confirmar qué libros
                  corresponden al régimen.
                </p>
                <div className="erp-barra mt-3">
                  {Object.entries(librosPle).map(([libro, nombre]) => (
                    <a
                      key={libro}
                      className="btn btn-outline"
                      download
                      href={`/sistema/contabilidad/exportar/ple?periodo=${periodo}&libro=${libro}`}
                    >
                      {nombre}
                    </a>
                  ))}
                </div>
              </>
            ) : (
              <p className="erp-muted text-sm">
                Se habilitan al cerrar el mes, para que no cambien después de
                entregarlos.
              </p>
            )}
          </section>
        </>
      )}
    </>
  );
}
