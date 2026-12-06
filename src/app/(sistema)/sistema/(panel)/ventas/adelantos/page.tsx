import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Desplegable } from "@/components/sistema/desplegable";
import { FiltroListado } from "@/components/sistema/filtro-listado";
import { requireAccess } from "@/lib/sistema/auth";
import {
  estadosAdelanto,
  mediosAdelanto,
  rolesAdelanto,
  rolesVerAdelantos,
} from "@/lib/sistema/adelantos";
import {
  consultaAdelantos,
  filtrosAdelantos,
  type FilaAdelanto,
} from "@/lib/sistema/adelantos-consulta";
import { rutaExportar } from "@/lib/sistema/demo-ruc";
import { dateTime, sol } from "@/lib/sistema/taller";
import { FormularioAdelanto, FormularioLiberar } from "./formularios";

const porPagina = 25;
const documentoAdelanto = z.object({
  origen: z.enum(["cotizacion", "orden"]),
  id: z.uuid(),
  documento: z.string(),
  cliente: z.string().nullable(),
  placa: z.string().nullable(),
  total: z.coerce.number(),
  adelantado: z.coerce.number(),
});

export default async function Adelantos({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { client, profile } = await requireAccess();
  if (!rolesVerAdelantos.includes(profile.rol)) notFound();
  const params = await searchParams;
  const f = filtrosAdelantos(params);
  const puedeCobrar = rolesAdelanto.includes(profile.rol);
  const termino =
    typeof params.documento === "string" ? params.documento.slice(0, 80) : "";
  const desde = (f.pagina - 1) * porPagina;
  const [lista, docs] = await Promise.all([
    consultaAdelantos(client, f).range(desde, desde + porPagina - 1),
    puedeCobrar
      ? client.rpc("documentos_para_adelanto", { p_termino: termino })
      : null,
  ]);
  const filas = (lista.data ?? []) as unknown as FilaAdelanto[];
  const documentos = z.array(documentoAdelanto).safeParse(docs?.data ?? []);
  const opciones = documentos.success
    ? documentos.data.map((d) => ({
        clave: `${d.origen}:${d.id}`,
        etiqueta: `${d.documento} · ${d.cliente ?? "Sin cliente"}${d.placa ? " · " + d.placa : ""} · Total ${sol.format(d.total)}${d.adelantado > 0 ? " · Adelantado " + sol.format(d.adelantado) : ""}`,
      }))
    : [];
  const ocultos = Object.fromEntries(
    Object.entries({ estado: f.estado, buscar: f.buscar }).filter(([, v]) => v),
  );
  const url = (pagina: number) =>
    "/sistema/ventas/adelantos?" +
    new URLSearchParams({
      ...Object.fromEntries(
        Object.entries({
          desde: f.desde,
          hasta: f.hasta,
          estado: f.estado,
          buscar: f.buscar,
        }).filter(([, v]) => v),
      ),
      pagina: String(pagina),
    });
  const total = lista.count ?? 0;

  return (
    <>
      <p className="erp-label">FINANZAS</p>
      <h1>Adelantos de clientes</h1>
      <Link className="underline" href="/sistema/ventas">
        Volver a ventas
      </Link>
      <p className="erp-muted">
        Cobros a cuenta de una cotización aprobada o de una orden de trabajo,
        antes de registrar la venta. Al convertir la cotización en venta, el
        adelanto se aplica solo como cobro; si el trabajo no se hace, el
        administrador lo devuelve o lo deja como saldo a favor del cliente.
      </p>

      {puedeCobrar && (
        <section className="erp-panel erp-card">
          <h2>Registrar adelanto</h2>
          <form
            method="get"
            className="erp-form flex flex-wrap items-end gap-2"
          >
            <label>
              Buscar cotización u OT (código, cliente o placa)
              <input name="documento" defaultValue={termino} maxLength={80} />
            </label>
            <button className="btn btn-outline">Buscar</button>
          </form>
          {docs?.error ? (
            <p role="alert" className="erp-notice">
              No se pudieron cargar las cotizaciones y órdenes disponibles.
            </p>
          ) : !opciones.length ? (
            <p className="erp-muted">
              No hay cotizaciones aprobadas ni órdenes de trabajo sin venta
              {termino ? " para esta búsqueda" : ""}.
            </p>
          ) : null}
          <Desplegable
            etiqueta="Nuevo adelanto"
            primario
            panel
            abierto={!!termino}
          >
            <FormularioAdelanto documentos={opciones} intento={randomUUID()} />
          </Desplegable>
        </section>
      )}

      <section className="erp-panel erp-card">
        <h2>Adelantos registrados</h2>
        <FiltroListado
          filtros={f}
          demoRuc={false}
          ocultos={ocultos}
          exportar={rutaExportar("/sistema/ventas/adelantos/exportar", {
            desde: f.desde,
            hasta: f.hasta,
            estado: f.estado,
            buscar: f.buscar,
          })}
        >
          <label>
            Estado{" "}
            <select name="estado" defaultValue={f.estado}>
              <option value="">Todos</option>
              {Object.entries(estadosAdelanto).map(([k, t]) => (
                <option key={k} value={k}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          <label>
            Buscar{" "}
            <input
              name="buscar"
              defaultValue={f.buscar}
              maxLength={60}
              placeholder="ADL, cliente, COT u OT"
            />
          </label>
        </FiltroListado>
        {lista.error ? (
          <p role="alert" className="erp-notice">
            No se pudieron cargar los adelantos.
          </p>
        ) : !filas.length ? (
          <p>No hay adelantos para estos filtros.</p>
        ) : (
          <div className="erp-table-wrap">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>Adelanto</th>
                  <th>Fecha</th>
                  <th>Cliente y documento</th>
                  <th>Medio</th>
                  <th>Importe</th>
                  <th>Aplicado</th>
                  <th>Disponible</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {filas.map((a) => (
                  <tr key={a.id}>
                    <td>{a.codigo}</td>
                    <td>{dateTime.format(new Date(a.registrado))}</td>
                    <td>
                      {a.cliente_id ? (
                        <Link
                          className="underline"
                          href={`/sistema/clientes/${a.cliente_id}/estado-cuenta`}
                        >
                          {a.cliente}
                        </Link>
                      ) : (
                        a.cliente
                      )}{" "}
                      · {a.documento}
                    </td>
                    <td>
                      {mediosAdelanto[a.medio as keyof typeof mediosAdelanto] ??
                        a.medio}
                      {a.referencia ? ` · ${a.referencia}` : ""}
                    </td>
                    <td>{sol.format(a.importe)}</td>
                    <td>{sol.format(a.aplicado)}</td>
                    <td>{sol.format(a.disponible)}</td>
                    <td>
                      {estadosAdelanto[a.estado] ?? a.estado}
                      {a.motivo_liberacion && (
                        <span className="erp-muted block text-sm">
                          {a.motivo_liberacion}
                          {a.referencia_devolucion
                            ? ` · ${a.referencia_devolucion}`
                            : ""}
                        </span>
                      )}
                      {profile.rol === "admin" &&
                        a.estado === "vigente" &&
                        a.disponible > 0 && (
                          <Desplegable etiqueta="Devolver o dejar a favor">
                            <FormularioLiberar
                              adelanto={a.id}
                              medio={a.medio}
                              conCliente={!!a.cliente_id}
                            />
                          </Desplegable>
                        )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <nav className="flex gap-2" aria-label="Paginación">
          <span>
            {total} adelantos · Página {f.pagina}
          </span>
          {f.pagina > 1 && <Link href={url(f.pagina - 1)}>Anterior</Link>}
          {f.pagina * porPagina < total && (
            <Link href={url(f.pagina + 1)}>Siguiente</Link>
          )}
        </nav>
        <p className="erp-muted text-sm">
          Un saldo a favor se aplica desde la venta del mismo cliente, en la
          sección Cobros.
        </p>
      </section>
    </>
  );
}
