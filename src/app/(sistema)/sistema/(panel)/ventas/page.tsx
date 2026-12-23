import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { TablaColumnas } from "@/components/sistema/tabla-columnas";
import { FiltroListado } from "@/components/sistema/filtro-listado";
import { parametrosFiltros, rutaExportar } from "@/lib/sistema/demo-ruc";
import {
  aplicarFiltrosVentas,
  comprobantesVenta,
  estadosVenta,
  filtrosVentas,
} from "@/lib/sistema/ventas-filtros";
import { dateTime, sol } from "@/lib/sistema/taller";
import {
  numeroVenta,
  rolesRegistrarVenta,
  rolesVentas,
} from "@/lib/sistema/ventas";

const porPagina = 30;
const pagina = z.coerce.number().int().min(1).max(100000).catch(1);

function Paginacion({
  actual,
  hayMas,
  ruta,
  etiqueta,
}: {
  actual: number;
  hayMas: boolean;
  ruta: (pagina: number) => string;
  etiqueta: string;
}) {
  if (actual === 1 && !hayMas) return null;
  return (
    <nav
      className="flex flex-wrap items-center gap-3 mt-4"
      aria-label={etiqueta}
    >
      {actual > 1 && (
        <Link className="btn btn-outline" href={ruta(actual - 1)}>
          Anterior
        </Link>
      )}
      <span>Página {actual}</span>
      {hayMas && (
        <Link className="btn btn-outline" href={ruta(actual + 1)}>
          Siguiente
        </Link>
      )}
    </nav>
  );
}

export default async function Ventas({
  searchParams,
}: {
  searchParams: Promise<{
    visita?: string;
    pagina?: string;
    cotizaciones?: string;
    vista?: string;
    desde?: string;
    hasta?: string;
    buscar?: string;
    estado?: string;
    comprobante?: string;
  }>;
}) {
  const { client, profile } = await requireAccess();
  if (!rolesVentas.includes(profile.rol)) notFound();
  const filtros = await searchParams;
  const f = filtrosVentas(filtros);
  const conFiltros = parametrosFiltros(f).toString();
  const visita = z.uuid().safeParse(filtros.visita);
  const paginaVentas = visita.success ? 1 : pagina.parse(filtros.pagina);
  const paginaCotizaciones = pagina.parse(filtros.cotizaciones);
  const canCreate =
    rolesRegistrarVenta.includes(profile.rol) && !visita.success;
  const desdeVentas = (paginaVentas - 1) * porPagina;
  const desdeCotizaciones = (paginaCotizaciones - 1) * porPagina;
  // ventas_demo_ruc_erp: mismas ventas que resumen_ventas_taller con la columna «fiscal».
  const consultaVentas = aplicarFiltrosVentas(
    client
      .from("ventas_demo_ruc_erp")
      .select(
        "id,numero,cliente,placa,registrada,total,saldo,anulada,situacion,total_neto,ajuste_parcial",
      ),
    f,
  );
  const [ventas, cotizaciones] = await Promise.all([
    (visita.success
      ? consultaVentas.eq("visita_id", visita.data)
      : consultaVentas
    )
      .order("registrada", { ascending: false })
      .order("numero", { ascending: false })
      .range(desdeVentas, desdeVentas + porPagina),
    canCreate
      ? client
          .from("cotizaciones_para_venta")
          .select("visita_id,placa,cliente,descripcion,total")
          .order("creada", { ascending: false })
          .order("visita_id")
          .range(desdeCotizaciones, desdeCotizaciones + porPagina)
      : null,
  ]);

  return (
    <>
      <header className="erp-section-header">
        <div>
          <p className="erp-label">OPERACIÓN</p>
          <h1>Ventas</h1>
        </div>
        <nav className="erp-barra" aria-label="Opciones de ventas">
          <Link className="btn btn-outline" href="/sistema/cxc">
            Cuentas por cobrar
          </Link>
          <Link className="btn btn-outline" href="/sistema/ventas/moneda">
            Dólares
          </Link>
          <Link className="btn btn-outline" href="/sistema/ventas/adelantos">
            Adelantos
          </Link>
          {canCreate && (
            <Link className="btn" href="/sistema/ventas/mostrador">
              Nueva venta de mostrador
            </Link>
          )}
        </nav>
      </header>
      {canCreate && (
        <section className="erp-panel erp-card">
          <h2>Cotizaciones aprobadas pendientes de venta</h2>
          {cotizaciones?.error ? (
            <p role="alert">No se pudieron cargar las cotizaciones.</p>
          ) : cotizaciones?.data?.length ? (
            <ul className="space-y-3">
              {cotizaciones.data.slice(0, porPagina).map((cotizacion) => (
                <li key={cotizacion.visita_id}>
                  <Link
                    className="underline font-semibold"
                    href={`/sistema/ventas/nueva?visita=${cotizacion.visita_id}`}
                  >
                    Crear venta · {cotizacion.placa} · {cotizacion.cliente}
                  </Link>
                  <p>
                    {cotizacion.descripcion} · {sol.format(cotizacion.total)}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <Link className="underline" href="/sistema/cotizaciones">
              Ver cotizaciones de servicio
            </Link>
          )}
          {!cotizaciones?.error && (
            <Paginacion
              actual={paginaCotizaciones}
              hayMas={(cotizaciones?.data?.length ?? 0) > porPagina}
              ruta={(numero) =>
                `/sistema/ventas?pagina=${paginaVentas}&cotizaciones=${numero}${conFiltros ? "&" + conFiltros : ""}`
              }
              etiqueta="Páginas de cotizaciones"
            />
          )}
        </section>
      )}
      <section className="erp-panel erp-card">
        <h2>{visita.success ? "Venta de la visita" : "Ventas registradas"}</h2>
        {visita.success && (
          <Link className="underline" href="/sistema/ventas">
            Ver todas las ventas
          </Link>
        )}
        {!visita.success && (
          <FiltroListado
            key={conFiltros}
            filtros={f}
            exportar={rutaExportar("/sistema/ventas/exportar", f)}
          >
            <label>
              Buscar{" "}
              <input
                type="search"
                name="buscar"
                maxLength={80}
                defaultValue={f.buscar}
                placeholder="Cliente, DNI/RUC, placa o número"
              />
            </label>
            <label>
              Cobro{" "}
              <select name="estado" defaultValue={f.estado}>
                <option value="">Todos</option>
                {Object.entries(estadosVenta).map(([valor, texto]) => (
                  <option key={valor} value={valor}>
                    {texto}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Comprobante{" "}
              <select name="comprobante" defaultValue={f.comprobante}>
                <option value="">Todos</option>
                {Object.entries(comprobantesVenta).map(([valor, texto]) => (
                  <option key={valor} value={valor}>
                    {texto}
                  </option>
                ))}
              </select>
            </label>
          </FiltroListado>
        )}
        {ventas.error ? (
          <p role="alert">No se pudo consultar el registro de ventas.</p>
        ) : ventas.data?.length ? (
          <TablaColumnas
            id="ventas"
            columnas={[
              "Número",
              "Cliente",
              "Placa",
              "Fecha",
              "Total neto",
              "Saldo",
              "Estado",
            ]}
          >
            <div className="erp-table-wrap mt-4">
              <table className="erp-table">
                <thead>
                  <tr>
                    <th scope="col">Número</th>
                    <th scope="col">Cliente</th>
                    <th scope="col">Placa</th>
                    <th scope="col">Fecha</th>
                    <th scope="col" className="erp-num">
                      Total neto
                    </th>
                    <th scope="col" className="erp-num">
                      Saldo
                    </th>
                    <th scope="col">Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {ventas.data.slice(0, porPagina).map((venta) => {
                    const porCobrar = !venta.anulada && Number(venta.saldo) > 0;
                    return (
                      <tr key={venta.id}>
                        <th scope="row">
                          <Link
                            className="underline whitespace-nowrap"
                            href={`/sistema/ventas/${venta.id}`}
                          >
                            {numeroVenta(venta.numero)}
                          </Link>
                        </th>
                        <td>{venta.cliente}</td>
                        <td>{venta.placa ?? "Mostrador"}</td>
                        <td className="whitespace-nowrap">
                          {dateTime.format(new Date(venta.registrada))}
                        </td>
                        <td className="erp-num">
                          {sol.format(venta.total_neto ?? venta.total)}
                        </td>
                        <td className="erp-num">
                          {venta.anulada ? "—" : sol.format(venta.saldo)}
                        </td>
                        <td className="whitespace-nowrap">
                          <span
                            className="erp-estado"
                            data-tono={
                              venta.anulada
                                ? undefined
                                : porCobrar
                                  ? "aviso"
                                  : "ok"
                            }
                          >
                            {venta.anulada
                              ? "Anulada"
                              : porCobrar
                                ? "Por cobrar"
                                : "Sin saldo"}
                          </span>
                          {venta.situacion !== "interno" && (
                            <span
                              className="erp-estado ml-2"
                              data-tono={
                                venta.situacion === "emitido"
                                  ? "ok"
                                  : venta.situacion === "anulado"
                                    ? undefined
                                    : "aviso"
                              }
                            >
                              {
                                comprobantesVenta[
                                  venta.situacion as keyof typeof comprobantesVenta
                                ]
                              }
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </TablaColumnas>
        ) : (
          <p className="mt-4">
            {conFiltros ? (
              <>
                Ninguna venta coincide con los filtros.{" "}
                <Link className="underline" href="/sistema/ventas">
                  Ver todas
                </Link>
              </>
            ) : (
              "Sin ventas registradas."
            )}
          </p>
        )}
        {!ventas.error && (
          <Paginacion
            actual={paginaVentas}
            hayMas={(ventas.data?.length ?? 0) > porPagina}
            ruta={(numero) =>
              `/sistema/ventas?pagina=${numero}&cotizaciones=${paginaCotizaciones}${conFiltros ? "&" + conFiltros : ""}`
            }
            etiqueta="Páginas de ventas"
          />
        )}
      </section>
    </>
  );
}
