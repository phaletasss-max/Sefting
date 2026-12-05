import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { FiltroListado } from "@/components/sistema/filtro-listado";
import {
  aplicarFiltros,
  filtrosListado,
  parametrosFiltros,
  rutaExportar,
} from "@/lib/sistema/demo-ruc";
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
  }>;
}) {
  const { client, profile } = await requireAccess();
  if (!rolesVentas.includes(profile.rol)) notFound();
  const filtros = await searchParams;
  const f = filtrosListado(filtros);
  const conFiltros = parametrosFiltros(f).toString();
  const visita = z.uuid().safeParse(filtros.visita);
  const paginaVentas = visita.success ? 1 : pagina.parse(filtros.pagina);
  const paginaCotizaciones = pagina.parse(filtros.cotizaciones);
  const canCreate =
    rolesRegistrarVenta.includes(profile.rol) && !visita.success;
  const desdeVentas = (paginaVentas - 1) * porPagina;
  const desdeCotizaciones = (paginaCotizaciones - 1) * porPagina;
  // ventas_demo_ruc_erp: mismas ventas que resumen_ventas_taller con la columna «fiscal».
  const consultaVentas = aplicarFiltros(
    client
      .from("ventas_demo_ruc_erp")
      .select("id,numero,cliente,placa,registrada,total,saldo,anulada,fiscal"),
    f,
    "registrada",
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
        <h1>Ventas</h1>
        {canCreate && (
          <Link className="btn" href="/sistema/ventas/mostrador">
            Nueva venta de mostrador
          </Link>
        )}
      </header>
      <Link className="btn btn-outline" href="/sistema/cxc">
        Cuentas por cobrar
      </Link>
      <Link className="btn btn-outline" href="/sistema/ventas/moneda">
        PEN / USD (prueba)
      </Link>
      {["admin", "caja"].includes(profile.rol) && (
        <Link className="btn btn-outline" href="/sistema/ventas/adelantos">
          Adelantos (prueba)
        </Link>
      )}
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
            filtros={f}
            exportar={rutaExportar("/sistema/ventas/exportar", f)}
          />
        )}
        {ventas.error ? (
          <p role="alert">No se pudo consultar el registro de ventas.</p>
        ) : ventas.data?.length ? (
          <ul className="space-y-3">
            {ventas.data.slice(0, porPagina).map((venta) => (
              <li key={venta.id}>
                <Link
                  className="underline font-semibold"
                  href={`/sistema/ventas/${venta.id}`}
                >
                  {numeroVenta(venta.numero)} · {venta.cliente} ·{" "}
                  {venta.placa ?? "Mostrador"}
                </Link>
                <p>
                  {dateTime.format(new Date(venta.registrada))} · Total{" "}
                  {sol.format(venta.total)} ·{" "}
                  {venta.anulada
                    ? "Anulada"
                    : `Saldo ${sol.format(venta.saldo)}`}
                  {venta.fiscal && " · RUC"}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p>Sin ventas registradas.</p>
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
