import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { filtrosCaja } from "@/lib/sistema/caja-control";
import { requireAccess } from "@/lib/sistema/auth";
import { dateTime, sol } from "@/lib/sistema/taller";
import { columnasTurno, rolesCaja, type Turno } from "./datos";
import { FormularioApertura } from "./formularios";

const porPagina = 25;

export default async function Caja({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { client, profile } = await requireAccess();
  if (!rolesCaja.includes(profile.rol)) notFound();

  const f = filtrosCaja(await searchParams),
    pagina = f.pagina;
  const desde = (pagina - 1) * porPagina;
  let consulta = client
    .from("resumen_turnos_caja")
    .select(columnasTurno, { count: "exact" });
  if (f.buscar) consulta = consulta.ilike("operador", "%" + f.buscar + "%");
  if (f.estado === "abierto") consulta = consulta.is("cerrada", null);
  if (f.estado === "cerrado") consulta = consulta.not("cerrada", "is", null);
  if (f.diferencia === "faltante") consulta = consulta.lt("diferencia", 0);
  if (f.diferencia === "sobrante") consulta = consulta.gt("diferencia", 0);
  if (f.diferencia === "cuadrado") consulta = consulta.eq("diferencia", 0);
  if (f.desde) consulta = consulta.gte("abierta", f.desde + "T00:00:00-05:00");
  if (f.hasta)
    consulta = consulta.lt("abierta", f.hastaExclusiva + "T00:00:00-05:00");
  function href(p: number) {
    const q = new URLSearchParams();
    for (const k of [
      "buscar",
      "estado",
      "diferencia",
      "desde",
      "hasta",
      "columnas",
      "orden",
    ] as const)
      if (f[k]) q.set(k, f[k]);
    q.set("pagina", String(p));
    return "/sistema/caja?" + q;
  }
  const [propio, turnos] = await Promise.all([
    client
      .from("resumen_turnos_caja")
      .select(columnasTurno)
      .eq("operador_id", profile.id)
      .is("cerrada", null)
      .maybeSingle(),
    f.rangoInvalido
      ? null
      : consulta
          .order("abierta", { ascending: f.orden === "asc" })
          .order("id")
          .range(desde, desde + porPagina - 1),
  ]);
  const abierto = propio.data as Turno | null;
  const filas = (turnos?.data ?? []) as Turno[];

  const total = turnos?.count ?? 0,
    paginas = Math.max(1, Math.ceil(total / porPagina));
  return (
    <>
      <header className="erp-section-header">
        <div>
          <p className="erp-label">FINANZAS</p>
          <h1>Caja y arqueo</h1>
        </div>
        {profile.rol === "admin" && (
          <Link href="/sistema/caja/bancos" className="btn btn-outline">
            Cuentas bancarias y conciliación
          </Link>
        )}
      </header>
      <section className="erp-panel erp-card">
        <h2>Mi turno</h2>
        {propio.error ? (
          <p className="erp-notice" role="alert">
            No se pudo consultar el turno abierto.
          </p>
        ) : abierto ? (
          <>
            <p>
              Abierto el {dateTime.format(new Date(abierto.abierta))}. Efectivo
              esperado {sol.format(abierto.efectivo_esperado)}.
            </p>
            <Link className="btn" href={`/sistema/caja/${abierto.id}`}>
              Abrir detalle del turno
            </Link>
          </>
        ) : (
          <>
            <p>
              Abre un turno para asociarle los cobros que registres desde
              Ventas.
            </p>
            <FormularioApertura intento={randomUUID()} />
          </>
        )}
      </section>
      <section className="erp-panel erp-card">
        <h2>Turnos de caja</h2>
        <form method="get" className="erp-form grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label>
              Operador
              <input name="buscar" defaultValue={f.buscar} maxLength={80} />
            </label>
            <label>
              Estado
              <select name="estado" defaultValue={f.estado}>
                <option value="">Todos</option>
                <option value="abierto">Abierto</option>
                <option value="cerrado">Cerrado</option>
              </select>
            </label>
            <label>
              Diferencia
              <select name="diferencia" defaultValue={f.diferencia}>
                <option value="">Todas</option>
                <option value="faltante">Faltante</option>
                <option value="sobrante">Sobrante</option>
                <option value="cuadrado">Cuadrado</option>
              </select>
            </label>
            <label>
              Desde (apertura)
              <input name="desde" type="date" defaultValue={f.desde} />
            </label>
            <label>
              Hasta (apertura)
              <input name="hasta" type="date" defaultValue={f.hasta} />
            </label>
            <label>
              Orden
              <select name="orden" defaultValue={f.orden}>
                <option value="desc">Recientes</option>
                <option value="asc">Antiguos</option>
              </select>
            </label>
            <label>
              Columnas
              <select name="columnas" defaultValue={f.columnas}>
                <option value="todas">Todas</option>
                <option value="compacta">Compacta</option>
              </select>
            </label>
          </div>
          <div className="flex gap-2">
            <button className="btn">Filtrar</button>
            <Link href="/sistema/caja" className="btn btn-outline">
              Limpiar
            </Link>
            <a
              className="btn btn-outline"
              href={"/sistema/caja/exportar?" + href(1).split("?")[1]}
            >
              Exportar a Excel
            </a>
          </div>
        </form>
        {f.rangoInvalido ? (
          <p role="alert" className="erp-notice">
            La fecha inicial no puede superar la final.
          </p>
        ) : turnos?.error ? (
          <p role="alert" className="erp-notice">
            No se pudo consultar el historial.
          </p>
        ) : (
          <>
            <p>
              {total} turnos · Página {pagina} de {paginas}
            </p>
            {filas.length ? (
              <div className="erp-table-wrap">
                <table className="erp-table">
                  <thead>
                    <tr>
                      <th>Operador</th>
                      <th>Apertura</th>
                      <th>Estado</th>
                      {f.columnas === "todas" && (
                        <>
                          <th>Fondo inicial</th>
                          <th>Cobros efectivo</th>
                          <th>Otros cobros</th>
                        </>
                      )}
                      <th>Esperado</th>
                      <th>Contado</th>
                      <th>Diferencia</th>
                      <th>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filas.map((t) => (
                      <tr key={t.id}>
                        <td>{t.operador}</td>
                        <td>{dateTime.format(new Date(t.abierta))}</td>
                        <td>{t.cerrada ? "Cerrado" : "Abierto"}</td>
                        {f.columnas === "todas" && (
                          <>
                            <td>{sol.format(t.apertura)}</td>
                            <td>{sol.format(t.cobros_efectivo)}</td>
                            <td>{sol.format(t.cobros_otros_medios)}</td>
                          </>
                        )}
                        <td>{sol.format(t.efectivo_esperado)}</td>
                        <td>
                          {t.efectivo_contado === null
                            ? "—"
                            : sol.format(t.efectivo_contado)}
                        </td>
                        <td>
                          {t.diferencia === null
                            ? "—"
                            : sol.format(t.diferencia)}
                        </td>
                        <td>
                          <div className="flex flex-wrap gap-2">
                            <Link
                              href={"/sistema/caja/" + t.id}
                              className="underline"
                            >
                              Detalle
                            </Link>
                            {t.cerrada && (
                              <a
                                className="underline"
                                href={
                                  "/sistema/documento/arqueo/" +
                                  t.id +
                                  "?descargar=1"
                                }
                              >
                                PDF
                              </a>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p>Sin turnos para los filtros seleccionados.</p>
            )}
            <nav aria-label="Paginación de turnos" className="flex gap-3">
              {pagina > 1 && (
                <Link className="btn btn-outline" href={href(pagina - 1)}>
                  Anterior
                </Link>
              )}
              {pagina < paginas && (
                <Link className="btn btn-outline" href={href(pagina + 1)}>
                  Siguiente
                </Link>
              )}
              {pagina > paginas && <Link href={href(1)}>Primera página</Link>}
            </nav>
          </>
        )}
      </section>
    </>
  );
}
