import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { consultarCuenta } from "@/lib/sistema/estado-cuenta-consulta";
import { tiposMovimiento } from "@/lib/sistema/estado-cuenta";
import { estadosCotizacion } from "@/lib/sistema/cotizaciones";
import { dateTime, sol, labels } from "@/lib/sistema/taller";
import {
  filtrosHistorial,
  movimientosHistorial,
  porPaginaHistorial,
  seccionesHistorial,
  type SeccionHistorial,
} from "@/lib/sistema/historial-cliente";

const titulos: Record<SeccionHistorial, string> = {
  vehiculos: "Vehículos",
  visitas: "Visitas y actas",
  cotizaciones: "Cotizaciones",
  ventas: "Ventas y comprobantes",
  cobros: "Cobros y adelantos",
  deuda: "Deuda pendiente",
};
const fecha = (s: string | null) => (s ? dateTime.format(new Date(s)) : "—");
export default async function Historial({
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
  const cliente = await client
    .from("clientes")
    .select("id,nombre,documento,fusionado_en")
    .eq("id", id.data)
    .maybeSingle();
  if (cliente.error)
    return (
      <p role="alert" className="erp-notice">
        No se pudo consultar el cliente.
      </p>
    );
  if (!cliente.data) notFound();
  const f = filtrosHistorial(await searchParams),
    ruta = "/sistema/clientes/" + id.data,
    base = ruta + "/historial";
  const href = (seccion: SeccionHistorial, pagina = 1) =>
    base + "?" + new URLSearchParams({ seccion, pagina: String(pagina) });
  let total = 0,
    error = false,
    contenido: React.ReactNode = null;
  if (f.seccion === "cotizaciones") {
    const q = await client
      .from("cotizaciones_erp")
      .select(
        "id,codigo,version,estado,creada,vence,total,presupuesto_global,reemplazada_por",
        { count: "exact" },
      )
      .eq("cliente_id", id.data)
      .order("creada", { ascending: false })
      .order("id")
      .range(f.desde, f.hasta);
    total = q.count ?? 0;
    error = !!q.error || q.count === null;
    contenido = (
      <div className="erp-table-wrap">
        <table className="erp-table">
          <thead>
            <tr>
              {["Cotización", "Fecha", "Estado", "Total", "Documentos"].map(
                (t) => (
                  <th key={t} scope="col">
                    {t}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {(q.data ?? []).map((x) => (
              <tr key={x.id}>
                <td>
                  <Link
                    className="underline"
                    href={"/sistema/cotizaciones/" + x.id}
                  >
                    {x.codigo} · v{x.version}
                  </Link>
                </td>
                <td>{fecha(x.creada)}</td>
                <td>
                  {estadosCotizacion[
                    x.estado as keyof typeof estadosCotizacion
                  ] ?? x.estado}
                  {x.reemplazada_por ? " · Reemplazada" : ""}
                  {x.presupuesto_global ? " · Histórica" : ""}
                </td>
                <td>{sol.format(x.total)}</td>
                <td>
                  <a
                    className="underline"
                    href={"/sistema/cotizaciones/" + x.id + "/pdf"}
                    target="_blank"
                    rel="noopener"
                  >
                    PDF
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  } else if (f.seccion === "visitas") {
    const q = await client
      .from("visitas")
      .select("id,estado,ingreso,salida,vehiculo:vehiculos(placa)", {
        count: "exact",
      })
      .eq("cliente_id", id.data)
      .order("ingreso", { ascending: false })
      .order("id")
      .range(f.desde, f.hasta);
    total = q.count ?? 0;
    error = !!q.error || q.count === null;
    contenido = (
      <div className="erp-table-wrap">
        <table className="erp-table">
          <thead>
            <tr>
              {["Vehículo", "Ingreso", "Salida", "Estado", "Documentos"].map(
                (t) => (
                  <th key={t} scope="col">
                    {t}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {(q.data ?? []).map((x) => {
              const v = Array.isArray(x.vehiculo) ? x.vehiculo[0] : x.vehiculo;
              return (
                <tr key={x.id}>
                  <td>{v?.placa ?? "—"}</td>
                  <td>{fecha(x.ingreso)}</td>
                  <td>{fecha(x.salida)}</td>
                  <td>{labels[x.estado as keyof typeof labels] ?? x.estado}</td>
                  <td>
                    <Link
                      className="underline"
                      href={"/sistema/taller/visita/" + x.id}
                    >
                      Visita, OT y actas
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  } else if (f.seccion === "vehiculos") {
    const q = await client
      .from("propietarios_vehiculo")
      .select(
        "id,relacion,principal,desde,hasta,vehiculo:vehiculos(id,placa,marca,modelo)",
        { count: "exact" },
      )
      .eq("cliente_id", id.data)
      .order("desde", { ascending: false })
      .order("id")
      .range(f.desde, f.hasta);
    total = q.count ?? 0;
    error = !!q.error || q.count === null;
    contenido = (
      <div className="erp-table-wrap">
        <table className="erp-table">
          <thead>
            <tr>
              {["Vehículo", "Relación", "Desde", "Hasta"].map((t) => (
                <th key={t} scope="col">
                  {t}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(q.data ?? []).map((x) => {
              const v = Array.isArray(x.vehiculo) ? x.vehiculo[0] : x.vehiculo;
              return (
                <tr key={x.id}>
                  <td>
                    {v?.id ? (
                      <Link
                        className="underline"
                        href={"/sistema/taller/vehiculo/" + v.id}
                      >
                        {v.placa} · {v.marca} {v.modelo}
                      </Link>
                    ) : (
                      "No disponible"
                    )}
                  </td>
                  <td>{x.principal ? "Propietario principal" : x.relacion}</td>
                  <td>{fecha(x.desde)}</td>
                  <td>{x.hasta ? fecha(x.hasta) : "Vigente"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  } else {
    const r = await consultarCuenta(client, id.data);
    error = r.estado !== "ok";
    if (r.estado === "ok") {
      const c = r.cuenta;
      if (f.seccion === "deuda") {
        contenido = (
          <>
            <dl className="erp-grid">
              {[
                ["Pendiente de ventas", c.saldoVentas],
                ["Adelantos disponibles", c.saldoFavor],
                [
                  c.saldo < 0 ? "Saldo a favor neto" : "Saldo por cobrar",
                  Math.abs(c.saldo),
                ],
              ].map(([t, n]) => (
                <div key={t}>
                  <dt>{t}</dt>
                  <dd className="text-xl font-semibold">
                    {sol.format(Number(n) / 100)}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="erp-muted">
              Saldo conciliado por la base, no implica autorización de crédito.
            </p>
          </>
        );
      } else {
        const filas = movimientosHistorial(c, f.seccion);
        total = filas.length;
        contenido = (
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
                    "Detalle",
                  ].map((t) => (
                    <th key={t} scope="col">
                      {t}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filas.slice(f.desde, f.hasta + 1).map((m) => (
                  <tr key={m.id}>
                    <td>{fecha(m.fecha)}</td>
                    <td>
                      {m.ventaPropia ? (
                        <Link
                          className="underline"
                          href={
                            "/sistema/ventas/" +
                            m.venta_id +
                            (f.seccion === "cobros" ? "#cobros" : "")
                          }
                        >
                          {m.documento}
                        </Link>
                      ) : (
                        m.documento
                      )}
                    </td>
                    <td>
                      {tiposMovimiento[m.tipo]}
                      {m.anulada ? " · Anulada" : ""}
                    </td>
                    <td>{m.cargo ? sol.format(m.cargo / 100) : "—"}</td>
                    <td>{m.abono ? sol.format(m.abono / 100) : "—"}</td>
                    <td>
                      {m.detalle ?? "—"}
                      {f.seccion === "ventas" && m.ventaPropia && (
                        <a
                          className="underline block"
                          href={
                            "/sistema/ventas/" +
                            m.venta_id +
                            "/pdf?doc=nota&formato=a4"
                          }
                          target="_blank"
                          rel="noopener"
                        >
                          Nota interna PDF
                        </a>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
    }
  }
  const paginas = Math.max(1, Math.ceil(total / porPaginaHistorial));
  return (
    <>
      <Link className="underline" href={ruta}>
        Volver a ficha del cliente
      </Link>
      <h1>Historial de {cliente.data.nombre}</h1>
      <p className="erp-muted">
        {cliente.data.documento ?? "Sin documento"}
        {cliente.data.fusionado_en ? " · Cliente fusionado" : ""}
      </p>
      <nav
        aria-label="Secciones del historial"
        className="flex flex-wrap gap-2"
      >
        {seccionesHistorial.map((s) => (
          <Link
            key={s}
            href={href(s)}
            aria-current={f.seccion === s ? "page" : undefined}
            className={f.seccion === s ? "btn" : "btn btn-outline"}
          >
            {titulos[s]}
          </Link>
        ))}
      </nav>
      <section className="erp-panel erp-card">
        <h2>{titulos[f.seccion]}</h2>
        {error ? (
          <p role="alert" className="erp-notice">
            No se pudo verificar el historial. No se muestran datos parciales.
          </p>
        ) : (
          <>
            {f.seccion !== "deuda" && (
              <p>
                {total} registros · página {f.pagina} de {paginas}
              </p>
            )}
            {contenido}
            {f.seccion !== "deuda" && (
              <>
                {total === 0 && <p>Sin registros.</p>}
                <nav aria-label="Paginación" className="flex gap-3">
                  {f.pagina > 1 && (
                    <Link
                      className="underline"
                      href={href(f.seccion, f.pagina - 1)}
                    >
                      Anterior
                    </Link>
                  )}
                  {f.pagina < paginas && (
                    <Link
                      className="underline"
                      href={href(f.seccion, f.pagina + 1)}
                    >
                      Siguiente
                    </Link>
                  )}
                  {f.pagina > paginas && (
                    <Link className="underline" href={href(f.seccion)}>
                      Primera página
                    </Link>
                  )}
                </nav>
              </>
            )}
          </>
        )}
        {["ventas", "cobros", "deuda"].includes(f.seccion) && (
          <Link className="btn btn-outline mt-3" href={ruta + "/estado-cuenta"}>
            Estado de cuenta y PDF
          </Link>
        )}
      </section>
    </>
  );
}
