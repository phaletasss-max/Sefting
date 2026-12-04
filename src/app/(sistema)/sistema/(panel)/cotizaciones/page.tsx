import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
import { dateTime, sol } from "@/lib/sistema/taller";
import {
  filtrosCotizaciones,
  rangoCotizaciones,
} from "@/lib/sistema/cotizaciones-borrador";
export default async function Quotes({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { client, profile } = await requireAccess();
  if (profile.rol === "mecanico") notFound();
  const f = filtrosCotizaciones(await searchParams);
  const rango = rangoCotizaciones(f.pagina);
  let q = client
    .from("cotizaciones")
    .select(
      "id,visita_id,vehiculo_id,cliente_id,descripcion,creada,subtotal,igv,total,rechazada,motivo_rechazo",
      { count: "exact" },
    );
  if (f.buscar) q = q.ilike("descripcion", "%" + f.buscar + "%");
  if (f.estado === "rechazada") q = q.not("rechazada", "is", null);
  if (f.estado === "vigente") q = q.is("rechazada", null);
  if (f.desde) q = q.gte("creada", f.desde + "T00:00:00-05:00");
  if (f.hasta) q = q.lt("creada", f.hastaExclusiva + "T00:00:00-05:00");
  const result = f.rangoInvalido
    ? null
    : await q
        .order("creada", { ascending: f.orden === "asc" })
        .order("id", { ascending: true })
        .range(rango.inicio, rango.fin);
  const filas = result?.data ?? [];
  const [v, c] = filas.length
    ? await Promise.all([
        client
          .from("vehiculos")
          .select("id,placa")
          .in("id", [...new Set(filas.map((x) => x.vehiculo_id))]),
        client
          .from("clientes")
          .select("id,nombre")
          .in("id", [...new Set(filas.map((x) => x.cliente_id))]),
      ])
    : [
        { data: [], error: null },
        { data: [], error: null },
      ];
  const placas = new Map(v.data?.map((x) => [x.id, x.placa])),
    clientes = new Map(c.data?.map((x) => [x.id, x.nombre]));
  const total = result?.count ?? 0,
    paginas = Math.max(1, Math.ceil(total / 25));
  function href(pagina: number) {
    const p = new URLSearchParams();
    for (const k of [
      "buscar",
      "estado",
      "desde",
      "hasta",
      "orden",
      "columnas",
    ] as const)
      if (f[k]) p.set(k, f[k]);
    p.set("pagina", String(pagina));
    return "/sistema/cotizaciones?" + p;
  }
  return (
    <>
      <p className="erp-label">COMERCIAL</p>
      <h1>Cotizaciones de servicio</h1>
      <p className="erp-muted">
        Historial real de cotizaciones del taller. El editor con líneas es una
        vista de desarrollo, aún sin persistencia.
      </p>
      <div className="flex flex-wrap gap-3">
        {["admin", "vendedor"].includes(profile.rol) && (
          <>
            <Link className="btn" href="/sistema/taller">
              Registrar desde visita
            </Link>
            <Link
              className="btn btn-outline"
              href="/sistema/cotizaciones/nueva"
            >
              Editor de cotización (borrador local)
            </Link>
          </>
        )}
      </div>
      <form method="get" className="erp-panel erp-card erp-form">
        <h2>Buscar y filtrar</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label>
            Descripción
            <input name="buscar" maxLength={80} defaultValue={f.buscar} />
          </label>
          <label>
            Estado de rechazo
            <select name="estado" defaultValue={f.estado}>
              <option value="">Todas</option>
              <option value="vigente">Sin rechazo registrado</option>
              <option value="rechazada">Rechazada</option>
            </select>
          </label>
          <label>
            Desde
            <input type="date" name="desde" defaultValue={f.desde} />
          </label>
          <label>
            Hasta
            <input type="date" name="hasta" defaultValue={f.hasta} />
          </label>
          <label>
            Orden
            <select name="orden" defaultValue={f.orden}>
              <option value="desc">Recientes</option>
              <option value="asc">Antiguas</option>
            </select>
          </label>
          <label>
            Columnas
            <select name="columnas" defaultValue={f.columnas}>
              <option value="todas">Todas</option>
              <option value="compacta">Compacta</option>
              <option value="importes">Importes</option>
            </select>
          </label>
        </div>
        <div className="flex gap-3">
          <button className="btn">Aplicar filtros</button>
          <Link href="/sistema/cotizaciones" className="btn btn-outline">
            Limpiar
          </Link>
        </div>
      </form>
      {f.rangoInvalido && (
        <p role="alert" className="erp-notice">
          La fecha inicial debe ser anterior o igual a la final.
        </p>
      )}
      {(result?.error || v.error || c.error) && (
        <p role="alert" className="erp-notice">
          No se pudieron consultar todos los datos.
        </p>
      )}
      <section className="erp-panel erp-card">
        <h2>Historial</h2>
        {result && !result.error ? (
          <>
            <p>
              {total} registros · Página {f.pagina} de {paginas}
            </p>
            {filas.length ? (
              <div className="erp-table-wrap">
                <table className="erp-table">
                  <thead>
                    <tr>
                      <th>Fecha</th>
                      <th>Placa</th>
                      {f.columnas !== "compacta" && <th>Cliente</th>}
                      <th>Descripción</th>
                      {f.columnas !== "compacta" && (
                        <>
                          <th>Subtotal</th>
                          <th>IGV</th>
                        </>
                      )}
                      <th>Total</th>
                      {f.columnas !== "importes" && <th>Rechazo</th>}
                      <th>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filas.map((x) => (
                      <tr key={x.id}>
                        <td>{dateTime.format(new Date(x.creada))}</td>
                        <td>{placas.get(x.vehiculo_id) ?? "—"}</td>
                        {f.columnas !== "compacta" && (
                          <td>{clientes.get(x.cliente_id) ?? "—"}</td>
                        )}
                        <td className="max-w-xs break-words">
                          {x.descripcion}
                        </td>
                        {f.columnas !== "compacta" && (
                          <>
                            <td>{sol.format(x.subtotal)}</td>
                            <td>{sol.format(x.igv)}</td>
                          </>
                        )}
                        <td>{sol.format(x.total)}</td>
                        {f.columnas !== "importes" && (
                          <td>
                            {x.rechazada
                              ? "Rechazada: " + (x.motivo_rechazo ?? "")
                              : "Sin rechazo registrado"}
                          </td>
                        )}
                        <td>
                          <Link
                            className="underline"
                            href={"/sistema/taller/visita/" + x.visita_id}
                          >
                            Ver visita
                          </Link>
                          <div className="flex flex-wrap gap-2">
                            <a
                              className="underline"
                              href={
                                "/sistema/documento/cotizacion/" + x.visita_id
                              }
                              target="_blank"
                              rel="noopener"
                            >
                              Ver / imprimir PDF
                            </a>
                            <a
                              className="underline"
                              href={
                                "/sistema/documento/cotizacion/" +
                                x.visita_id +
                                "?descargar=1"
                              }
                            >
                              Descargar PDF
                            </a>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p>No hay cotizaciones para los filtros seleccionados.</p>
            )}
            <nav aria-label="Paginación" className="flex gap-3">
              {f.pagina > 1 && (
                <Link className="btn btn-outline" href={href(f.pagina - 1)}>
                  Anterior
                </Link>
              )}
              {f.pagina < paginas && (
                <Link className="btn btn-outline" href={href(f.pagina + 1)}>
                  Siguiente
                </Link>
              )}
              {f.pagina > paginas && <Link href={href(1)}>Primera página</Link>}
            </nav>
          </>
        ) : (
          <p>Corrige los filtros o vuelve a intentar.</p>
        )}
      </section>
    </>
  );
}
