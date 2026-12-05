import Link from "next/link";
import { Desplegable } from "@/components/sistema/desplegable";
import { requireAccess } from "@/lib/sistema/auth";
import { leerConfigCpe } from "@/lib/sistema/cpe/config";
import { leerParametros } from "@/lib/sistema/parametros";
import { dateTime } from "@/lib/sistema/taller";
import {
  FijarMetodoCosteo,
  FormularioParametros,
  RegistrarSerie,
} from "./formulario";

export default async function Parametros() {
  const { client } = await requireAccess(true);
  const p = await leerParametros(client);
  const cpe = leerConfigCpe();
  const entorno = cpe.listo
    ? {
        serie_factura: cpe.config.series.factura,
        serie_boleta: cpe.config.series.boleta,
        serie_nc_factura: cpe.config.seriesNota.factura,
        serie_nc_boleta: cpe.config.seriesNota.boleta,
      }
    : {
        serie_factura: "F001",
        serie_boleta: "B001",
        serie_nc_factura: "FC01",
        serie_nc_boleta: "BC01",
      };
  return (
    <>
      <p className="erp-label">CONFIGURACIÓN</p>
      <h1>Series y parámetros</h1>
      <Link className="underline" href="/sistema/configuracion">
        Volver a configuración
      </Link>
      {!p ? (
        <p className="erp-notice" role="alert">
          No se pudieron leer los parámetros. Si la migración de parámetros aún
          no se aplicó en la base, pide que se aplique.
        </p>
      ) : (
        <>
          <p className="erp-muted">
            IGV: {p.igv_porcentaje} % (lo fija la ley; lo calcula la base).
            {p.actualizado &&
              " Última actualización: " +
                dateTime.format(new Date(p.actualizado)) +
                "."}
          </p>
          <FormularioParametros
            datos={{
              vigencia_cotizacion_dias: String(p.vigencia_cotizacion_dias),
              descuento_maximo_porcentaje:
                p.descuento_maximo_porcentaje === null
                  ? ""
                  : String(p.descuento_maximo_porcentaje),
              medios_pago: p.medios_pago,
              serie_factura: p.series?.factura ?? "",
              serie_boleta: p.series?.boleta ?? "",
              serie_nc_factura: p.series?.nc_factura ?? "",
              serie_nc_boleta: p.series?.nc_boleta ?? "",
            }}
            seriesEntorno={entorno}
          />

          <h2>Método de costeo</h2>
          <section className="erp-card erp-panel">
            {p.metodo_costeo ? (
              <p>
                Promedio ponderado móvil, fijado el{" "}
                {dateTime.format(new Date(p.metodo_costeo_fijado!))}. No se
                puede cambiar.
              </p>
            ) : (
              <Desplegable etiqueta="Fijar el método de costeo">
                <FijarMetodoCosteo />
              </Desplegable>
            )}
          </section>

          <h2>Correlativos de comprobantes</h2>
          <section className="erp-card erp-panel">
            {p.correlativos?.length ? (
              <div className="erp-table-wrap">
                <table className="erp-table">
                  <thead>
                    <tr>
                      <th scope="col">Ambiente</th>
                      <th scope="col">Serie</th>
                      <th scope="col">Siguiente número</th>
                      <th scope="col">Emitidos en el ERP</th>
                    </tr>
                  </thead>
                  <tbody>
                    {p.correlativos.map((c) => (
                      <tr key={c.ambiente + c.serie}>
                        <td>
                          {c.ambiente === "produccion"
                            ? "Producción"
                            : "Pruebas"}
                        </td>
                        <td>{c.serie}</td>
                        <td>{c.siguiente}</td>
                        <td>{c.emitidos}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="erp-muted">
                Aún no hay series con comprobantes. La primera emisión crea la
                serie desde el número 1, salvo que la registres aquí antes.
              </p>
            )}
            <Desplegable etiqueta="Registrar o adelantar una serie">
              <RegistrarSerie />
            </Desplegable>
          </section>
        </>
      )}
    </>
  );
}
