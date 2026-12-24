import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { FiltroListado } from "@/components/sistema/filtro-listado";
import { requireAccess } from "@/lib/sistema/auth";
import { tiposMovimiento } from "@/lib/sistema/estado-cuenta";
import {
  consultarCuenta,
  filtrosCuenta,
} from "@/lib/sistema/estado-cuenta-consulta";
import { parametrosFiltros } from "@/lib/sistema/demo-ruc";
import { dateTime, sol } from "@/lib/sistema/taller";
import { CorreoDocumento } from "../../../correo-documento";

const porPagina = 50;

export default async function Estado({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { client, profile } = await requireAccess();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success || !["admin", "vendedor", "caja"].includes(profile.rol))
    notFound();
  const query = await searchParams;
  const f = filtrosCuenta(query);
  const resultado = await consultarCuenta(client, id.data, f);
  if (resultado.estado === "no_existe") notFound();
  const ruta = "/sistema/clientes/" + id.data;
  const filtrosUrl = parametrosFiltros(f).toString();
  const pdf =
    "/sistema/documento/estado-cuenta/" +
    id.data +
    (filtrosUrl ? "?" + filtrosUrl : "");
  if (resultado.estado !== "ok")
    return (
      <>
        <Link href={ruta}>Volver al cliente</Link>
        <h1>Estado de cuenta</h1>
        <p role="alert" className="erp-notice">
          No se pudo verificar el saldo. Actualiza la consulta; no se presentan
          totales inconsistentes.
        </p>
      </>
    );
  const { cliente, cuenta: c } = resultado;
  const pagina = z.coerce
    .number()
    .int()
    .min(1)
    .max(10000)
    .catch(1)
    .parse(query.pagina);
  const paginas = Math.max(1, Math.ceil(c.movimientos.length / porPagina));
  const enlace = (n: number) => {
    const p = parametrosFiltros(f);
    p.set("pagina", String(n));
    return ruta + "/estado-cuenta?" + p.toString();
  };
  const conPeriodo = !!(f.desde || f.hasta);
  return (
    <>
      <Link className="underline" href={ruta}>
        Volver al cliente
      </Link>
      <p className="erp-label">CLIENTES</p>
      <h1>Estado de cuenta</h1>
      <p>
        {cliente.nombre} · {cliente.documento ?? "Sin documento"}
        {!cliente.activo && " · Inactivo"}
      </p>
      <p className="erp-muted">
        Ventas, cobros, anulaciones (con su nota de crédito), devoluciones y
        adelantos del cliente, en soles. Un cargo aumenta lo que debe; un abono
        lo reduce. No es una autorización de crédito.
      </p>
      <FiltroListado filtros={f} demoRuc={false} />
      <div className="flex flex-wrap gap-2">
        <a
          className="btn btn-outline"
          href={pdf}
          target="_blank"
          rel="noopener"
        >
          Ver / imprimir PDF
        </a>
        <a
          className="btn btn-outline"
          href={pdf + (filtrosUrl ? "&" : "?") + "descargar=1"}
        >
          Descargar PDF
        </a>
      </div>
      <CorreoDocumento
        client={client}
        clase="estado_cuenta"
        referencia={id.data}
        campos={f}
      />
      <section className="erp-panel erp-card">
        <h2>Saldo actual</h2>
        <dl className="grid gap-3 sm:grid-cols-3">
          {[
            ["Pendiente de ventas", c.saldoVentas],
            ["Saldo a favor (adelantos)", c.saldoFavor],
            [c.saldo < 0 ? "Saldo a favor neto" : "Saldo por cobrar", c.saldo],
          ].map(([k, n]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd className="text-xl font-semibold">
                {sol.format(Math.abs(Number(n)) / 100)}
              </dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="erp-panel erp-card">
        <h2>{conPeriodo ? "Resumen del periodo" : "Resumen"}</h2>
        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ...(conPeriodo ? [["Saldo anterior", c.saldoAnterior]] : []),
            ["Ventas", c.totales.ventas],
            ["Anulaciones", c.totales.anulaciones],
            ["Cobros", c.totales.cobros],
            ["Devoluciones", c.totales.devoluciones],
            ["Adelantos recibidos", c.totales.adelantos],
            ["Adelantos devueltos", c.totales.adelantosDevueltos],
            [conPeriodo ? "Saldo al cierre" : "Saldo", c.saldoFinal],
          ].map(([k, n]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd className="font-semibold">{sol.format(Number(n) / 100)}</dd>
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
                  "Documento",
                  "Movimiento",
                  "Cargo",
                  "Abono",
                  "Saldo",
                ].map((t) => (
                  <th scope="col" key={t}>
                    {t}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {c.movimientos
                .slice((pagina - 1) * porPagina, pagina * porPagina)
                .map((m) => (
                  <tr key={m.id}>
                    <td>{dateTime.format(new Date(m.fecha))}</td>
                    <td>
                      {m.venta_id ? (
                        <Link
                          className="underline"
                          href={"/sistema/ventas/" + m.venta_id}
                        >
                          {m.documento}
                        </Link>
                      ) : (
                        m.documento
                      )}
                    </td>
                    <td>
                      {tiposMovimiento[m.tipo]}
                      {m.detalle && (
                        <span className="erp-muted block text-sm">
                          {m.detalle}
                        </span>
                      )}
                    </td>
                    <td>{m.cargo ? sol.format(m.cargo / 100) : ""}</td>
                    <td>{m.abono ? sol.format(m.abono / 100) : ""}</td>
                    <td>{sol.format(m.saldo / 100)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        {!c.movimientos.length && <p>Sin movimientos en este periodo.</p>}
        <nav className="flex gap-2" aria-label="Paginación de movimientos">
          {pagina > 1 && <Link href={enlace(pagina - 1)}>Anterior</Link>}
          {pagina < paginas && <Link href={enlace(pagina + 1)}>Siguiente</Link>}
          {pagina > paginas && <Link href={enlace(1)}>Primera página</Link>}
        </nav>
      </section>
    </>
  );
}
