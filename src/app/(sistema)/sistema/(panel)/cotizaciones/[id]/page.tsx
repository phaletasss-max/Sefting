import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import {
  estadosCotizacion,
  fechaVigenciaCotizacion,
  origenesCotizacion,
} from "@/lib/sistema/cotizaciones";
import { dateTime, sol } from "@/lib/sistema/taller";

const cantidad = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 3 });
type Linea = {
  id: string;
  descripcion: string;
  cantidad: number;
  unidad: string;
  precio_unitario: number;
  descuento: number;
  afectacion: "gravado" | "exonerado";
  subtotal: number;
  igv: number;
  total: number;
};

export default async function DetalleCotizacion({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { client, profile } = await requireAccess();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success || profile.rol === "mecanico") notFound();

  const { data: c, error } = await client
    .from("resumen_cotizaciones_erp")
    .select(
      "codigo,version,origen,visita_id,creada,vence,estado,condiciones,garantia,subtotal,igv,total,presupuesto_global,motivo_rechazo,cliente,placa,lineas",
    )
    .eq("id", id.data)
    .maybeSingle();
  if (error)
    return (
      <p className="erp-notice" role="alert">
        No se pudo consultar la cotización. Vuelve a intentar.
      </p>
    );
  if (!c) notFound();

  const lineas: Linea[] = c.lineas;
  const pdf =
    c.presupuesto_global && c.visita_id
      ? "/sistema/documento/cotizacion/" + c.visita_id
      : null;

  return (
    <>
      <Link className="underline" href="/sistema/cotizaciones">
        Volver a cotizaciones
      </Link>
      <h1>Cotización {c.codigo}</h1>
      <div className="flex flex-wrap gap-3">
        {c.visita_id && (
          <Link
            className="btn btn-outline"
            href={"/sistema/taller/visita/" + c.visita_id}
          >
            Ver visita
          </Link>
        )}
        {pdf && (
          <a
            className="btn btn-outline"
            href={pdf}
            target="_blank"
            rel="noopener"
          >
            Ver / imprimir PDF
          </a>
        )}
      </div>

      <section className="erp-panel erp-card">
        <h2>Datos de la cotización</h2>
        <dl className="erp-grid">
          <div>
            <dt>Cliente</dt>
            <dd>{c.cliente}</dd>
          </div>
          <div>
            <dt>Origen</dt>
            <dd>
              {origenesCotizacion[c.origen as keyof typeof origenesCotizacion]}
            </dd>
          </div>
          {c.placa && (
            <div>
              <dt>Placa</dt>
              <dd>{c.placa}</dd>
            </div>
          )}
          <div>
            <dt>Estado</dt>
            <dd>
              {estadosCotizacion[c.estado as keyof typeof estadosCotizacion]}
            </dd>
          </div>
          <div>
            <dt>Versión</dt>
            <dd>{c.version}</dd>
          </div>
          <div>
            <dt>Fecha de registro</dt>
            <dd>{dateTime.format(new Date(c.creada))}</dd>
          </div>
          <div>
            <dt>Vence</dt>
            <dd>
              {fechaVigenciaCotizacion.format(new Date(c.vence + "T00:00:00Z"))}
            </dd>
          </div>
        </dl>
        {c.motivo_rechazo && (
          <p className="erp-notice mt-3">{c.motivo_rechazo}</p>
        )}
        {c.presupuesto_global && (
          <p className="erp-muted mt-3">Presupuesto global del taller.</p>
        )}
      </section>

      <section className="erp-panel erp-card">
        <h2>Productos y servicios</h2>
        <div className="erp-table-wrap">
          <table className="erp-table">
            <thead>
              <tr>
                <th scope="col">Descripción</th>
                <th scope="col">Cantidad</th>
                <th scope="col">Unidad</th>
                <th scope="col">Precio unitario</th>
                <th scope="col">Descuento</th>
                <th scope="col">Afectación</th>
                <th scope="col">Subtotal</th>
                <th scope="col">IGV</th>
                <th scope="col">Total</th>
              </tr>
            </thead>
            <tbody>
              {lineas.map((linea) => (
                <tr key={linea.id}>
                  <th scope="row" className="min-w-48 break-words">
                    {linea.descripcion}
                  </th>
                  <td>{cantidad.format(linea.cantidad)}</td>
                  <td>{linea.unidad}</td>
                  <td>{sol.format(linea.precio_unitario)}</td>
                  <td>{sol.format(linea.descuento)}</td>
                  <td>
                    {linea.afectacion === "gravado" ? "Gravado" : "Exonerado"}
                  </td>
                  <td>{sol.format(linea.subtotal)}</td>
                  <td>{sol.format(linea.igv)}</td>
                  <td>{sol.format(linea.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="erp-grid mt-3">
          <div>
            <dt>Subtotal</dt>
            <dd>{sol.format(c.subtotal)}</dd>
          </div>
          <div>
            <dt>IGV</dt>
            <dd>{sol.format(c.igv)}</dd>
          </div>
          <div className="font-bold">
            <dt>Total</dt>
            <dd>{sol.format(c.total)}</dd>
          </div>
        </dl>
      </section>

      {(c.condiciones || c.garantia) && (
        <section className="erp-panel erp-card">
          <h2>Condiciones comerciales</h2>
          {c.condiciones && (
            <p className="whitespace-pre-wrap break-words">{c.condiciones}</p>
          )}
          {c.garantia && (
            <div className="mt-3">
              <h3>Garantía</h3>
              <p className="whitespace-pre-wrap break-words">{c.garantia}</p>
            </div>
          )}
        </section>
      )}
    </>
  );
}
