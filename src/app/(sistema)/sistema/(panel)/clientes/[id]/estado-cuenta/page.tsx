import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { consultarCuenta } from "@/lib/sistema/estado-cuenta-consulta";
import { dateTime, sol } from "@/lib/sistema/taller";
export default async function Estado({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ pagina?: string }>;
}) {
  const { client, profile } = await requireAccess();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success || !["admin", "vendedor", "caja"].includes(profile.rol))
    notFound();
  const resultado = await consultarCuenta(client, id.data);
  if (resultado.estado === "no_existe") notFound();
  const ruta = "/sistema/clientes/" + id.data,
    pdf = "/sistema/documento/estado-cuenta/" + id.data;
  if (resultado.estado !== "ok")
    return (
      <>
        <Link href={ruta}>Volver al cliente</Link>
        <h1>Estado de cuenta</h1>
        <p role="alert" className="erp-notice">
          {resultado.estado === "limite"
            ? "El historial supera el límite de consulta (500 ventas o 2000 cobros). Se requiere un reporte en base de datos; no se muestran totales parciales."
            : "No se pudo verificar el saldo. Actualiza la consulta; no se presentan totales inconsistentes."}
        </p>
      </>
    );
  const { cliente, cuenta: c } = resultado,
    pagina = z.coerce
      .number()
      .int()
      .min(1)
      .max(1000)
      .catch(1)
      .parse((await searchParams).pagina),
    paginas = Math.max(1, Math.ceil(c.movimientos.length / 25));
  return (
    <>
      <Link className="underline" href={ruta}>
        Volver al cliente
      </Link>
      <p className="erp-label">CLIENTES</p>
      <h1>Estado de cuenta</h1>
      <p>
        {cliente.nombre} · {cliente.documento ?? "Sin documento"}
      </p>
      <p className="erp-muted">
        Consulta del historial de ventas registradas en PEN. No incluye
        adelantos aún no integrados ni ajustes fiscales independientes. No es
        una autorización de crédito.
      </p>
      <div className="flex flex-wrap gap-2">
        <a
          className="btn btn-outline"
          href={pdf}
          target="_blank"
          rel="noopener"
        >
          Ver / imprimir PDF
        </a>
        <a className="btn btn-outline" href={pdf + "?descargar=1"}>
          Descargar PDF
        </a>
      </div>
      <section className="erp-panel erp-card">
        <h2>Resumen</h2>
        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[
            ["Ventas", c.total],
            ["Anulaciones", c.anulado],
            ["Cobros", c.cobrado],
            ["Devoluciones", c.devuelto],
            ["Saldo pendiente", c.saldo],
          ].map(([k, n]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd className="text-xl font-semibold">
                {sol.format(Number(n) / 100)}
              </dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="erp-panel erp-card">
        <h2>Movimientos por fecha</h2>
        <p>
          {c.movimientos.length} movimientos · Página {pagina} de {paginas}
        </p>
        <div className="erp-table-wrap">
          <table className="erp-table">
            <thead>
              <tr>
                {[
                  "Fecha",
                  "Venta",
                  "Movimiento",
                  "Cargo",
                  "Abono",
                  "Saldo acumulado",
                ].map((t) => (
                  <th scope="col" key={t}>
                    {t}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {c.movimientos.slice((pagina - 1) * 25, pagina * 25).map((m) => (
                <tr key={m.id}>
                  <td>{dateTime.format(new Date(m.fecha))}</td>
                  <td>NV-{m.numero}</td>
                  <td>
                    {m.tipo} {m.detalle}
                  </td>
                  <td>{sol.format(m.cargo / 100)}</td>
                  <td>{sol.format(m.abono / 100)}</td>
                  <td>{sol.format(m.saldo / 100)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!c.movimientos.length && <p>Sin movimientos registrados.</p>}
        <nav className="flex gap-2" aria-label="Paginación de movimientos">
          {pagina > 1 && (
            <Link href={ruta + "/estado-cuenta?pagina=" + (pagina - 1)}>
              Anterior
            </Link>
          )}
          {pagina < paginas && (
            <Link href={ruta + "/estado-cuenta?pagina=" + (pagina + 1)}>
              Siguiente
            </Link>
          )}
          {pagina > paginas && (
            <Link href={ruta + "/estado-cuenta"}>Primera página</Link>
          )}
        </nav>
      </section>
    </>
  );
}
