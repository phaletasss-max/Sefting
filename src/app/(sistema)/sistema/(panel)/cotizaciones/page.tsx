import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
import { dateTime, sol } from "@/lib/sistema/taller";
import {
  estadosCotizacion,
  fechaVigenciaCotizacion,
  filtrosCotizaciones,
  puedeGestionarCotizaciones,
  rangoCotizaciones,
} from "@/lib/sistema/cotizaciones";

type Vendedor = { id: string; nombre: string };

const tonosCotizacion: Record<string, "ok" | "aviso" | undefined> = {
  enviada: "aviso",
  aprobada: "ok",
};

export default async function Quotes({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { client, profile } = await requireAccess();
  if (profile.rol === "mecanico") notFound();
  const [vigencia, vendedores, parametros] = await Promise.all([
    client.rpc("vencer_cotizaciones"),
    client.rpc("vendedores_cotizaciones_erp"),
    searchParams,
  ]);
  if (vigencia.error)
    return (
      <p className="erp-notice" role="alert">
        No se pudo actualizar la vigencia de las cotizaciones. Vuelve a
        intentar.
      </p>
    );
  const f = filtrosCotizaciones(parametros);
  const rango = rangoCotizaciones(f.pagina);
  let q = client
    .from("resumen_cotizaciones_erp")
    .select(
      "id,codigo,version,visita_id,cliente,placa,descripcion,creada,vence,subtotal,igv,total,estado,presupuesto_global,motivo_rechazo,reemplazada_por,vendedor_id",
      { count: "exact" },
    );
  if (f.buscar) {
    q = /^COT-\d+$/i.test(f.buscar)
      ? q.ilike("codigo", f.buscar)
      : q.ilike("descripcion", "%" + f.buscar + "%");
  }
  if (f.estado === "vigente") q = q.neq("estado", "rechazada");
  else if (f.estado) q = q.eq("estado", f.estado);
  if (f.vendedor) q = q.eq("vendedor_id", f.vendedor);
  if (f.porVencer) q = q.eq("por_vencer", true).order("vence");
  if (f.desde) q = q.gte("creada", f.desde + "T00:00:00-05:00");
  if (f.hasta) q = q.lt("creada", f.hastaExclusiva + "T00:00:00-05:00");
  const result = f.rangoInvalido
    ? null
    : await q
        .order("creada", { ascending: f.orden === "asc" })
        .order("id", { ascending: true })
        .range(rango.inicio, rango.fin);
  const filas = result?.data ?? [];
  const opcionesVendedores: Vendedor[] = vendedores.data ?? [];
  const nombres = new Map(
    opcionesVendedores.map(({ id, nombre }) => [id, nombre]),
  );
  const total = result?.count ?? 0,
    paginas = Math.max(1, Math.ceil(total / 25));
  function href(pagina: number, porVencer = f.porVencer) {
    const p = new URLSearchParams();
    for (const k of [
      "buscar",
      "vendedor",
      "desde",
      "hasta",
      "orden",
      "columnas",
    ] as const)
      if (f[k]) p.set(k, f[k]);
    if (porVencer) p.set("porVencer", "1");
    else if (f.estado) p.set("estado", f.estado);
    if (pagina > 1) p.set("pagina", String(pagina));
    const consulta = p.toString();
    return consulta
      ? `/sistema/cotizaciones?${consulta}`
      : "/sistema/cotizaciones";
  }
  return (
    <>
      <header className="erp-section-header">
        <div>
          <p className="erp-label">COMERCIAL</p>
          <h1>Cotizaciones</h1>
        </div>
        <nav className="erp-barra" aria-label="Opciones de cotizaciones">
          {profile.rol === "admin" && (
            <Link
              className="btn btn-outline"
              href="/sistema/cotizaciones/descuentos"
            >
              Autorizaciones de descuentos
            </Link>
          )}
          {puedeGestionarCotizaciones(profile.rol) && (
            <>
              <Link className="btn btn-outline" href="/sistema/taller">
                Cotizar desde una visita
              </Link>
              <Link className="btn" href="/sistema/cotizaciones/nueva">
                Nueva cotización de mostrador
              </Link>
            </>
          )}
        </nav>
      </header>
      <nav aria-label="Vistas de cotizaciones" className="erp-segmentado">
        <Link
          href={href(1, false)}
          aria-current={f.porVencer ? undefined : "page"}
        >
          Todas las cotizaciones
        </Link>
        <Link
          href={href(1, true)}
          aria-current={f.porVencer ? "page" : undefined}
        >
          Por vencer
        </Link>
      </nav>
      <form key={href(1)} method="get" className="erp-panel erp-card erp-form">
        <h2>Buscar y filtrar</h2>
        {f.porVencer && <input type="hidden" name="porVencer" value="1" />}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label>
            Descripción o número de cotización
            <input name="buscar" maxLength={80} defaultValue={f.buscar} />
          </label>
          {!f.porVencer && (
            <label>
              Estado
              <select name="estado" defaultValue={f.estado}>
                <option value="">Todos</option>
                {Object.entries(estadosCotizacion).map(([valor, texto]) => (
                  <option key={valor} value={valor}>
                    {texto}
                  </option>
                ))}
                <option value="vigente">Sin rechazo registrado</option>
              </select>
            </label>
          )}
          <label>
            Vendedor
            <select name="vendedor" defaultValue={f.vendedor}>
              <option value="">Todos</option>
              {opcionesVendedores.map(({ id, nombre }) => (
                <option key={id} value={id}>
                  {nombre}
                </option>
              ))}
              {f.vendedor && !nombres.has(f.vendedor) && (
                <option value={f.vendedor}>Vendedor no disponible</option>
              )}
            </select>
          </label>
          <label>
            Creadas desde
            <input type="date" name="desde" defaultValue={f.desde} />
          </label>
          <label>
            Creadas hasta
            <input type="date" name="hasta" defaultValue={f.hasta} />
          </label>
          {f.porVencer ? (
            <input type="hidden" name="orden" value={f.orden} />
          ) : (
            <label>
              Orden
              <select name="orden" defaultValue={f.orden}>
                <option value="desc">Recientes</option>
                <option value="asc">Antiguas</option>
              </select>
            </label>
          )}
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
          <Link
            href={
              f.porVencer
                ? "/sistema/cotizaciones?porVencer=1"
                : "/sistema/cotizaciones"
            }
            className="btn btn-outline"
          >
            Limpiar
          </Link>
          <a
            className="btn btn-outline"
            href={"/sistema/cotizaciones/exportar?" + href(1).split("?")[1]}
          >
            Exportar a Excel
          </a>
        </div>
      </form>
      {f.rangoInvalido && (
        <p role="alert" className="erp-notice">
          La fecha inicial debe ser anterior o igual a la final.
        </p>
      )}
      {result?.error && (
        <p role="alert" className="erp-notice">
          No se pudieron consultar las cotizaciones. Vuelve a intentar.
        </p>
      )}
      {vendedores.error && (
        <p role="alert" className="erp-notice">
          No se pudo consultar la lista de vendedores. Vuelve a intentar.
        </p>
      )}
      <section className="erp-panel erp-card">
        <h2>{f.porVencer ? "Cotizaciones por vencer" : "Historial"}</h2>
        {f.porVencer && (
          <p className="erp-muted">
            Enviadas que vencen hoy o en los próximos tres días.
          </p>
        )}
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
                      <th>Número</th>
                      <th>{f.porVencer ? "Vence" : "Creada"}</th>
                      {f.porVencer && f.columnas !== "compacta" && (
                        <th>Creada</th>
                      )}
                      <th>Placa</th>
                      {f.columnas !== "compacta" && <th>Cliente</th>}
                      {f.columnas !== "compacta" && <th>Vendedor</th>}
                      <th>Descripción</th>
                      {f.columnas !== "compacta" && (
                        <>
                          <th className="erp-num">Subtotal</th>
                          <th className="erp-num">IGV</th>
                        </>
                      )}
                      <th className="erp-num">Total</th>
                      {f.columnas !== "importes" && <th>Estado</th>}
                      <th>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filas.map((x) => (
                      <tr key={x.id}>
                        <th scope="row">
                          <Link
                            className="underline whitespace-nowrap"
                            href={"/sistema/cotizaciones/" + x.id}
                          >
                            {x.codigo}
                          </Link>
                          {x.version > 1 && <p>Versión {x.version}</p>}
                          {x.reemplazada_por && <p>Reemplazada</p>}
                        </th>
                        <td>
                          {f.porVencer
                            ? fechaVigenciaCotizacion.format(
                                new Date(`${x.vence}T00:00:00Z`),
                              )
                            : dateTime.format(new Date(x.creada))}
                        </td>
                        {f.porVencer && f.columnas !== "compacta" && (
                          <td>{dateTime.format(new Date(x.creada))}</td>
                        )}
                        <td>{x.placa ?? "—"}</td>
                        {f.columnas !== "compacta" && (
                          <td>{x.cliente ?? "—"}</td>
                        )}
                        {f.columnas !== "compacta" && (
                          <td>{nombres.get(x.vendedor_id) ?? "—"}</td>
                        )}
                        <td className="max-w-xs break-words">
                          {x.descripcion?.slice(0, 240)}
                          {x.descripcion?.length > 240 ? "…" : ""}
                        </td>
                        {f.columnas !== "compacta" && (
                          <>
                            <td className="erp-num">
                              {sol.format(x.subtotal)}
                            </td>
                            <td className="erp-num">{sol.format(x.igv)}</td>
                          </>
                        )}
                        <td className="erp-num">{sol.format(x.total)}</td>
                        {f.columnas !== "importes" && (
                          <td>
                            <span
                              className="erp-estado"
                              data-tono={tonosCotizacion[x.estado]}
                            >
                              {
                                estadosCotizacion[
                                  x.estado as keyof typeof estadosCotizacion
                                ]
                              }
                            </span>
                            {x.motivo_rechazo && <p>{x.motivo_rechazo}</p>}
                          </td>
                        )}
                        <td>
                          {x.visita_id && (
                            <Link
                              className="underline"
                              href={"/sistema/taller/visita/" + x.visita_id}
                            >
                              Visita
                            </Link>
                          )}
                          {
                            <div className="flex flex-wrap gap-2">
                              <a
                                className="underline"
                                href={"/sistema/cotizaciones/" + x.id + "/pdf"}
                                target="_blank"
                                rel="noopener"
                              >
                                Ver PDF
                              </a>
                              <a
                                className="underline"
                                href={
                                  "/sistema/cotizaciones/" +
                                  x.id +
                                  "/pdf" +
                                  "?descargar=1"
                                }
                              >
                                Descargar
                              </a>
                            </div>
                          }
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
