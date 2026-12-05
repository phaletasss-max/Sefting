import Link from "next/link";
import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { requireAccess } from "@/lib/sistema/auth";
import {
  nombrePeriodo,
  nombreRegimen,
  periodoActualLima,
  periodoElegido,
} from "@/lib/sistema/regimen";
import {
  registroCompras,
  registroVentas,
  tiposComprobante,
} from "@/lib/sistema/registros-tributarios";
import { sol } from "@/lib/sistema/taller";

const maximoEnPantalla = 200;
const fecha = (texto: string) =>
  new Intl.DateTimeFormat("es-PE", { timeZone: "UTC" }).format(
    new Date(`${texto.slice(0, 10)}T00:00:00Z`),
  );

export default async function RegistrosTributarios({
  searchParams,
}: {
  searchParams: Promise<{ periodo?: string }>;
}) {
  const { client, profile } = await requireAccess();
  if (!["admin", "caja"].includes(profile.rol)) notFound();
  const actual = periodoActualLima();
  const periodo = periodoElegido((await searchParams).periodo, actual);
  const [v, c] = await Promise.all([
    client.rpc("registro_ventas_erp", { p_periodo: periodo }),
    client.rpc("registro_compras_erp", { p_periodo: periodo }),
  ]);
  const ventas = registroVentas.safeParse(v.data);
  const compras = registroCompras.safeParse(c.data);
  const datos = ventas.success ? ventas.data : null;
  const exportar = (tipo: string) =>
    `/sistema/reportes/registros/exportar?tipo=${tipo}&periodo=${periodo}`;

  return (
    <>
      <Link className="underline" href="/sistema/reportes">
        Volver a reportes
      </Link>
      <header className="erp-section-header">
        <div>
          <p className="erp-label">GESTIÓN</p>
          <h1>Registro de Ventas y de Compras</h1>
          <p className="erp-muted">
            Comprobantes del periodo para revisión del contador. Usa el régimen
            que regía en el mes elegido.
          </p>
        </div>
        <form className="erp-form erp-inline-form" method="get">
          <label>
            Periodo{" "}
            <input
              type="month"
              name="periodo"
              defaultValue={periodo}
              max={actual}
              min="2000-01"
              required
            />
          </label>
          <button className="btn btn-outline">Ver</button>
        </form>
      </header>

      {!ventas.success || !compras.success ? (
        <p className="erp-notice" role="alert">
          No se pudieron preparar los registros. Revisa en Diagnóstico que las
          migraciones estén aplicadas.
        </p>
      ) : (
        <>
          <section className="erp-panel erp-card">
            <h2>
              {nombrePeriodo(periodo)} · {nombreRegimen(datos?.regimen)}
            </h2>
            {datos?.aplica ? (
              <p className="erp-muted text-sm">
                Exporta a Excel para que el contador lo revise. El formato
                oficial (PLE o SIRE) se definirá con el contador; los totales
                cuadrarán con lo aceptado por el proveedor electrónico cuando
                esté homologado (PT-14.1).
              </p>
            ) : (
              <p className="erp-notice" role="status">
                {datos?.regimen === "NRUS"
                  ? "Con Nuevo RUS no se llevan el Registro de Ventas ni el de Compras. Los datos se muestran solo como referencia."
                  : "La empresa no tenía régimen registrado en este periodo: confirma con el contador qué registros corresponden."}
              </p>
            )}
          </section>

          <section className="erp-panel erp-card" aria-labelledby="rv">
            <header className="erp-section-header">
              <div>
                <h2 id="rv">Registro de Ventas</h2>
                <p className="erp-muted text-sm">
                  {ventas.data.cantidad} comprobante(s) · aceptados: base{" "}
                  {sol.format(ventas.data.base)}, IGV{" "}
                  {sol.format(ventas.data.igv)}, total{" "}
                  {sol.format(ventas.data.total)}
                  {ventas.data.no_aceptados > 0 &&
                    ` · ${ventas.data.no_aceptados} sin aceptar (no suman)`}
                </p>
              </div>
              {ventas.data.aplica && ventas.data.cantidad > 0 && (
                <a
                  className="btn btn-outline"
                  href={exportar("ventas")}
                  download
                >
                  <Download size={16} aria-hidden="true" />
                  Exportar a Excel
                </a>
              )}
            </header>
            {ventas.data.filas.length === 0 ? (
              <p>Sin comprobantes emitidos en producción en este periodo.</p>
            ) : (
              <div className="erp-table-wrap">
                <table className="erp-table">
                  <thead>
                    <tr>
                      <th scope="col">Fecha</th>
                      <th scope="col">Comprobante</th>
                      <th scope="col">Cliente</th>
                      <th scope="col">Base</th>
                      <th scope="col">IGV</th>
                      <th scope="col">Total</th>
                      <th scope="col">Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ventas.data.filas.slice(0, maximoEnPantalla).map((f) => (
                      <tr key={`${f.tipo}-${f.serie}-${f.numero}`}>
                        <td>{fecha(f.fecha)}</td>
                        <th scope="row">
                          {tiposComprobante[f.tipo]} {f.serie}-{f.numero}
                          {f.modifica && (
                            <span className="erp-muted text-sm">
                              {" "}
                              · modifica {f.modifica}
                            </span>
                          )}
                          {f.nota_credito && (
                            <span className="erp-muted text-sm">
                              {" "}
                              · NC {f.nota_credito}
                            </span>
                          )}
                        </th>
                        <td>
                          {f.receptor}
                          <span className="erp-muted text-sm">
                            {" "}
                            · {f.documento}
                          </span>
                        </td>
                        <td>{sol.format(f.base)}</td>
                        <td>{sol.format(f.igv)}</td>
                        <td>{sol.format(f.total)}</td>
                        <td>{f.estado}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {ventas.data.filas.length > maximoEnPantalla && (
              <p className="erp-muted text-sm">
                Se muestran {maximoEnPantalla} de {ventas.data.filas.length}{" "}
                filas; el Excel las incluye todas.
              </p>
            )}
          </section>

          <section className="erp-panel erp-card" aria-labelledby="rc">
            <header className="erp-section-header">
              <div>
                <h2 id="rc">Registro de Compras</h2>
                <p className="erp-muted text-sm">
                  {compras.data.cantidad} compra(s) recibida(s) · total{" "}
                  {sol.format(compras.data.total)}
                  {compras.data.sin_referencia > 0 &&
                    ` · ${compras.data.sin_referencia} sin comprobante del proveedor`}
                </p>
              </div>
              {compras.data.aplica && compras.data.cantidad > 0 && (
                <a
                  className="btn btn-outline"
                  href={exportar("compras")}
                  download
                >
                  <Download size={16} aria-hidden="true" />
                  Exportar a Excel
                </a>
              )}
            </header>
            {compras.data.igv_estimado && (
              <p className="erp-muted text-sm">
                El ERP aún no guarda el IGV de cada compra: la base y el IGV se
                estiman sobre el total facturado. Revísalos con el comprobante
                del proveedor.
              </p>
            )}
            {compras.data.filas.length === 0 ? (
              <p>Sin compras recibidas en este periodo.</p>
            ) : (
              <div className="erp-table-wrap">
                <table className="erp-table">
                  <thead>
                    <tr>
                      <th scope="col">Fecha</th>
                      <th scope="col">Orden</th>
                      <th scope="col">Proveedor</th>
                      <th scope="col">Comprobante</th>
                      <th scope="col">Base</th>
                      <th scope="col">IGV</th>
                      <th scope="col">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {compras.data.filas.slice(0, maximoEnPantalla).map((f) => (
                      <tr key={f.orden}>
                        <td>{fecha(f.fecha)}</td>
                        <th scope="row">OC-{f.orden}</th>
                        <td>
                          {f.proveedor}
                          {f.documento && (
                            <span className="erp-muted text-sm">
                              {" "}
                              · RUC {f.documento}
                            </span>
                          )}
                        </td>
                        <td>{f.referencia ?? "Sin registrar"}</td>
                        <td>{sol.format(f.base)}</td>
                        <td>{sol.format(f.igv)}</td>
                        <td>{sol.format(f.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}
