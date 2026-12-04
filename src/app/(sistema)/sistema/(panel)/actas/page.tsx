import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
import { dateTime } from "@/lib/sistema/taller";
import {
  columnasActas,
  filtrosActas,
  intervaloActas,
  siguienteDia,
  tamanoPaginaActas,
  textoBusquedaActas,
  type ColumnaActa,
} from "@/lib/sistema/listado-actas";
type Fila = {
  id: string;
  tipo: string;
  visita_id: string;
  registrada: string;
  kilometraje: number;
  conforme: boolean | null;
  vehiculo_id: string;
  cliente_id: string;
};
export default async function Acts({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { client, profile } = await requireAccess();
  if (profile.rol === "mecanico") notFound();
  const f = filtrosActas(await searchParams);
  const buscar = textoBusquedaActas(f.buscar);
  const rango = intervaloActas(f.pagina);
  // Las consultas usan las políticas existentes. No se realizan escrituras.
  let query = client
    .from("actas")
    .select(
      "id,tipo,visita_id,registrada,kilometraje,conforme,vehiculo_id,cliente_id",
      { count: "exact" },
    );
  let errorBusqueda = false;
  if (buscar) {
    const [vehiculos, clientes] = await Promise.all([
      client
        .from("vehiculos")
        .select("id")
        .ilike("placa", "%" + buscar + "%")
        .limit(51),
      client
        .from("clientes")
        .select("id")
        .ilike("nombre", "%" + buscar + "%")
        .limit(51),
    ]);
    if (
      vehiculos.error ||
      clientes.error ||
      (vehiculos.data?.length ?? 0) > 50 ||
      (clientes.data?.length ?? 0) > 50
    )
      errorBusqueda = true;
    else {
      const v = vehiculos.data?.map((x) => x.id) ?? [],
        c = clientes.data?.map((x) => x.id) ?? [];
      const condiciones = [
        v.length ? "vehiculo_id.in.(" + v.join(",") + ")" : "",
        c.length ? "cliente_id.in.(" + c.join(",") + ")" : "",
      ].filter(Boolean);
      query = condiciones.length
        ? query.or(condiciones.join(","))
        : query.eq("id", "00000000-0000-0000-0000-000000000000");
    }
  }
  if (f.tipo) query = query.eq("tipo", f.tipo);
  if (f.conforme) query = query.eq("tipo", "salida");
  if (f.conforme === "si" || f.conforme === "no")
    query = query.eq("conforme", f.conforme === "si");
  if (f.conforme === "pendiente") query = query.is("conforme", null);
  if (f.desde) query = query.gte("registrada", f.desde + "T00:00:00-05:00");
  if (f.hasta)
    query = query.lt("registrada", siguienteDia(f.hasta) + "T00:00:00-05:00");
  const result =
    errorBusqueda || f.fechaInvalida
      ? null
      : await query
          .order("registrada", { ascending: f.orden === "asc" })
          .order("id", { ascending: true })
          .range(rango.inicio, rango.fin);
  const filas = (result?.data ?? []) as unknown as Fila[];
  const [vDatos, cDatos] = filas.length
    ? await Promise.all([
        client
          .from("vehiculos")
          .select("id,placa")
          .in("id", [...new Set(filas.map((a) => a.vehiculo_id))]),
        client
          .from("clientes")
          .select("id,nombre")
          .in("id", [...new Set(filas.map((a) => a.cliente_id))]),
      ])
    : [
        { data: [], error: null },
        { data: [], error: null },
      ];
  const placas = new Map(vDatos.data?.map((v) => [v.id, v.placa])),
    nombres = new Map(cDatos.data?.map((c) => [c.id, c.nombre]));
  const total = result?.count ?? 0,
    paginas = Math.max(1, Math.ceil(total / tamanoPaginaActas));
  function href(pagina: number) {
    const p = new URLSearchParams();
    for (const k of [
      "buscar",
      "tipo",
      "conforme",
      "desde",
      "hasta",
      "orden",
    ] as const)
      if (f[k]) p.set(k, f[k]);
    p.set("columnas", f.columnas.join(","));
    p.set("pagina", String(pagina));
    return "/sistema/actas?" + p;
  }
  function celda(a: Fila, k: ColumnaActa) {
    switch (k) {
      case "tipo":
        return a.tipo === "ingreso" ? "Ingreso" : "Salida y conformidad";
      case "registrada":
        return dateTime.format(new Date(a.registrada));
      case "placa":
        return placas.get(a.vehiculo_id) ?? "—";
      case "cliente":
        return nombres.get(a.cliente_id) ?? "—";
      case "kilometraje":
        return a.kilometraje + " km";
      case "conforme":
        return a.tipo === "ingreso"
          ? "No aplica"
          : a.conforme === null
            ? "Sin registrar"
            : a.conforme
              ? "Conforme"
              : "Con observaciones";
    }
  }
  return (
    <>
      <p className="erp-label">TALLER</p>
      <h1>Actas de ingreso y conformidad</h1>
      <div className="flex flex-wrap gap-3">
        <Link className="btn" href="/sistema/taller">
          Registrar ingreso desde taller
        </Link>
        <Link className="btn btn-outline" href="/sistema/actas/evidencias">
          Laboratorio de evidencias
        </Link>
        <a
          className="btn btn-outline"
          href="/sistema/documento/plantilla/ingreso"
          target="_blank"
          rel="noopener"
        >
          Plantilla de ingreso
        </a>
        <a
          className="btn btn-outline"
          href="/sistema/documento/plantilla/salida"
          target="_blank"
          rel="noopener"
        >
          Plantilla de conformidad
        </a>
      </div>
      <form method="get" className="erp-panel erp-card erp-form">
        <h2>Buscar y filtrar</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label>
            Placa o cliente
            <input name="buscar" defaultValue={f.buscar} maxLength={80} />
          </label>
          <label>
            Tipo
            <select name="tipo" defaultValue={f.tipo}>
              <option value="">Todos</option>
              <option value="ingreso">Ingreso</option>
              <option value="salida">Salida</option>
            </select>
          </label>
          <label>
            Conformidad (salida)
            <select name="conforme" defaultValue={f.conforme}>
              <option value="">Todas</option>
              <option value="si">Conforme</option>
              <option value="no">Con observaciones</option>
              <option value="pendiente">Sin registrar</option>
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
              <option value="desc">Más recientes</option>
              <option value="asc">Más antiguas</option>
            </select>
          </label>
        </div>
        <fieldset>
          <legend>Columnas visibles</legend>
          <label>
            Configuración
            <select name="columnas" defaultValue={f.columnas.join(",")}>
              <option value="tipo,registrada,placa,cliente,kilometraje,conforme">
                Todas
              </option>
              <option value="tipo,registrada,placa,cliente">Recepción</option>
              <option value="tipo,registrada,placa,conforme">
                Conformidad
              </option>
              <option value="tipo,placa,kilometraje">Vehículo</option>
            </select>
          </label>
        </fieldset>
        <div className="flex gap-3">
          <button className="btn" type="submit">
            Aplicar
          </button>
          <Link href="/sistema/actas" className="btn btn-outline">
            Limpiar
          </Link>
        </div>
      </form>
      {f.fechaInvalida && (
        <p role="alert" className="erp-notice">
          La fecha inicial no puede ser posterior a la final.
        </p>
      )}
      {errorBusqueda && (
        <p role="alert" className="erp-notice">
          No se pudo completar la búsqueda. Intenta una placa o un nombre más
          específico.
        </p>
      )}
      {(vDatos.error || cDatos.error) && (
        <p role="alert" className="erp-notice">
          No se pudieron consultar algunos datos de clientes o vehículos.
        </p>
      )}
      {result?.error && (
        <p role="alert" className="erp-notice">
          No se pudieron consultar las actas.
        </p>
      )}
      <section className="erp-panel erp-card">
        <h2>Historial de actas</h2>
        {result && !result.error ? (
          <>
            <p className="erp-muted">
              {total} registros · Página {f.pagina} de {paginas}
            </p>
            {filas.length ? (
              <div className="erp-table-wrap">
                <table className="erp-table">
                  <thead>
                    <tr>
                      {columnasActas
                        .filter(([k]) => f.columnas.includes(k))
                        .map(([k, t]) => (
                          <th scope="col" key={k}>
                            {t}
                          </th>
                        ))}
                      <th scope="col">Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filas.map((a) => (
                      <tr key={a.id}>
                        {f.columnas.map((k) => (
                          <td key={k}>{celda(a, k)}</td>
                        ))}
                        <td>
                          <div className="flex flex-wrap gap-2">
                            <Link
                              className="underline"
                              href={"/sistema/taller/visita/" + a.visita_id}
                            >
                              Ver visita
                            </Link>
                            <a
                              className="underline"
                              href={
                                "/sistema/documento/" +
                                a.tipo +
                                "/" +
                                a.visita_id
                              }
                              target="_blank"
                              rel="noopener"
                            >
                              Ver / imprimir
                            </a>
                            <a
                              className="underline"
                              href={
                                "/sistema/documento/" +
                                a.tipo +
                                "/" +
                                a.visita_id +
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
              <p>No hay actas que coincidan con los filtros.</p>
            )}
            <nav
              aria-label="Paginación de actas"
              className="flex flex-wrap gap-3"
            >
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
              {f.pagina > paginas && (
                <Link href={href(1)}>Volver a la primera página</Link>
              )}
            </nav>
          </>
        ) : (
          <p>Corrige los filtros o vuelve a intentar.</p>
        )}
      </section>
    </>
  );
}
