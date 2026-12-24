import { randomUUID } from "node:crypto";
import Link from "next/link";
import { Plus } from "lucide-react";
import { z } from "zod";
import { Desplegable } from "@/components/sistema/desplegable";
import { redirect } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
import { TablaColumnas } from "@/components/sistema/tabla-columnas";
import { misPermisos } from "@/lib/sistema/acceso-accion";
import { FiltroListado } from "@/components/sistema/filtro-listado";
import {
  aplicarFiltros,
  filtrosListado,
  parametrosFiltros,
  rutaExportar,
} from "@/lib/sistema/demo-ruc";
import { leerStockCritico, lineasSugeridas } from "@/lib/sistema/stock-critico";
import { dateTime, sol } from "@/lib/sistema/taller";
import { FormularioTopeAprobacion } from "./aprobacion";
import { FormularioCompra, FormularioProveedor } from "./formularios";
import { ComprasPorRecibir } from "./por-recibir";

const estadosAprobacion = {
  borrador: "Borrador",
  por_aprobar: "Por aprobar",
  aprobada: "Aprobada, pendiente de recepción",
} as const;

export default async function Compras({
  searchParams,
}: {
  searchParams: Promise<{
    pagina?: string;
    proveedor?: string;
    desde?: string;
    hasta?: string;
    sugeridas?: string;
    recibida?: string;
    aprobacion?: string;
  }>;
}) {
  const { client, profile } = await requireAccess();
  const filtros = await searchParams;
  if (profile.rol !== "admin") {
    // Quien solo recibe (almacén, PT-31.1) ve las órdenes por ingresar, sin importes.
    if (!(await misPermisos()).has("compra.recibir")) redirect("/sistema");
    return <ComprasPorRecibir recibida={filtros.recibida === "1"} />;
  }
  const f = filtrosListado(filtros);
  const porAprobar = filtros.aprobacion === "por_aprobar";
  const conFiltros =
    parametrosFiltros({ desde: f.desde, hasta: f.hasta }) +
    (porAprobar ? "&aprobacion=por_aprobar" : "");
  const pagina = z.coerce
    .number()
    .int()
    .min(1)
    .max(10000)
    .catch(1)
    .parse(filtros.pagina);
  const desde = (pagina - 1) * 30;
  const consultaOrdenes = aplicarFiltros(
    client
      .from("compras_erp")
      .select(
        "id,numero,proveedor_nombre,total,creada_en,recibida_en,recepcion_iniciada_en,anulada,aprobacion",
      ),
    f,
    "creada_en",
    false,
  );
  const [proveedores, ordenes, topes] = await Promise.all([
    client
      .from("proveedores_erp")
      .select("id,nombre,ruc")
      .order("nombre")
      .order("id"),
    (porAprobar
      ? consultaOrdenes.eq("aprobacion", "por_aprobar").is("anulada", null)
      : consultaOrdenes
    )
      .order("creada_en", { ascending: false })
      .order("numero", { ascending: false })
      .range(desde, desde + 30),
    client
      .from("tope_aprobacion_compras")
      .select("id,tope,motivo,registrado")
      .order("registrado", { ascending: false })
      .order("id", { ascending: false })
      .limit(5),
  ]);
  const topeActual = topes.data?.[0];
  // Orden precargada con las compras sugeridas por stock mínimo (PT-02.4).
  const sugeridas =
    filtros.sugeridas === "1"
      ? lineasSugeridas(
          leerStockCritico((await client.rpc("stock_critico_erp")).data) ?? [],
        )
      : [];
  const solicitudProveedor = randomUUID();
  const proveedor = proveedores.data?.find(
    (item) => item.id === filtros.proveedor,
  );
  return (
    <>
      <header className="erp-section-header">
        <div>
          <p className="erp-label">ABASTECIMIENTO</p>
          <h1>Compras y proveedores</h1>
        </div>
        <Link href="/sistema/cxp" className="btn btn-outline">
          Cuentas por pagar
        </Link>
      </header>
      <Desplegable
        // Cada carga trae una solicitud nueva: tras registrar un proveedor el formulario se
        // vuelve a montar vacío y el siguiente no reutiliza el identificador del anterior.
        key={solicitudProveedor}
        primario
        panel
        etiqueta={
          <>
            <Plus size={18} aria-hidden="true" />
            Nuevo proveedor
          </>
        }
        etiquetaAbierta="Cancelar"
      >
        <h2>Registrar proveedor</h2>
        <FormularioProveedor solicitud={solicitudProveedor} />
      </Desplegable>
      <section className="erp-panel erp-card">
        <h2>Tope de aprobación</h2>
        {topes.error ? (
          <p role="alert">No se pudo consultar el tope de aprobación.</p>
        ) : (
          <>
            <p>
              {topeActual
                ? `Las órdenes de hasta ${sol.format(topeActual.tope)} se aprueban solas al enviarlas; las que lo superan las aprueba un administrador.`
                : "Sin tope configurado: toda orden enviada queda por aprobar hasta que un administrador la apruebe."}
            </p>
            <Desplegable
              etiqueta={topeActual ? "Cambiar el tope" : "Configurar el tope"}
              etiquetaAbierta="Cancelar"
            >
              <FormularioTopeAprobacion
                actual={topeActual ? String(topeActual.tope) : ""}
              />
              {topes.data.length > 0 && (
                <ul className="space-y-1 text-sm erp-muted">
                  {topes.data.map((item) => (
                    <li key={item.id}>
                      {dateTime.format(new Date(item.registrado))} ·{" "}
                      {sol.format(item.tope)} · {item.motivo}
                    </li>
                  ))}
                </ul>
              )}
            </Desplegable>
          </>
        )}
      </section>
      <section id="nueva-orden" className="erp-panel erp-card">
        <h2>Nueva orden de compra</h2>
        {proveedor && (
          <p role="status">Proveedor seleccionado: {proveedor.nombre}.</p>
        )}
        {filtros.sugeridas === "1" && (
          <p role="status">
            {sugeridas.length
              ? `Se precargaron ${sugeridas.length} líneas con la compra sugerida por stock mínimo. Revisa cantidades y costos antes de guardar.`
              : "No hay compras sugeridas por stock mínimo."}
          </p>
        )}
        {proveedores.error ? (
          <p role="alert">No se pudieron cargar los proveedores.</p>
        ) : proveedores.data.length ? (
          <FormularioCompra
            key={`${proveedor?.id ?? "nueva"}-${sugeridas.length}`}
            solicitud={randomUUID()}
            proveedores={proveedores.data.map(({ id, nombre, ruc }) => ({
              id,
              nombre: ruc ? `${nombre} · ${ruc}` : nombre,
            }))}
            proveedorInicial={proveedor?.id ?? ""}
            iniciales={sugeridas}
          />
        ) : (
          <p>Registra un proveedor para crear la primera orden.</p>
        )}
      </section>
      <section id="ordenes" className="erp-panel erp-card">
        <h2>Órdenes de compra</h2>
        {porAprobar && (
          <p className="erp-notice" role="status">
            Se muestran solo las órdenes por aprobar.{" "}
            <Link className="underline" href="/sistema/compras#ordenes">
              Ver todas
            </Link>
          </p>
        )}
        <FiltroListado
          filtros={f}
          demoRuc={false}
          exportar={rutaExportar("/sistema/compras/exportar", {
            desde: f.desde,
            hasta: f.hasta,
          })}
        />
        {ordenes.error ? (
          <p role="alert">No se pudieron cargar las órdenes.</p>
        ) : ordenes.data.length ? (
          <TablaColumnas
            id="compras"
            columnas={["Orden", "Proveedor", "Fecha", "Total", "Estado"]}
          >
            <div className="erp-table-wrap">
              <table className="erp-table">
                <thead>
                  <tr>
                    <th scope="col">Orden</th>
                    <th scope="col">Proveedor</th>
                    <th scope="col">Fecha</th>
                    <th scope="col" className="erp-num">
                      Total
                    </th>
                    <th scope="col">Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {ordenes.data.slice(0, 30).map((orden) => (
                    <tr key={orden.id}>
                      <th scope="row">
                        <Link
                          href={`/sistema/compras/${orden.id}`}
                          className="underline whitespace-nowrap"
                        >
                          OC-{orden.numero}
                        </Link>
                      </th>
                      <td>{orden.proveedor_nombre}</td>
                      <td className="whitespace-nowrap">
                        {dateTime.format(new Date(orden.creada_en))}
                      </td>
                      <td className="erp-num">{sol.format(orden.total)}</td>
                      <td>
                        <span
                          className="erp-estado"
                          data-tono={
                            orden.anulada
                              ? undefined
                              : orden.recibida_en
                                ? "ok"
                                : "aviso"
                          }
                        >
                          {orden.anulada
                            ? "Anulada"
                            : orden.recibida_en
                              ? "Recibida"
                              : orden.recepcion_iniciada_en
                                ? "Recibida parcialmente"
                                : estadosAprobacion[
                                    orden.aprobacion as keyof typeof estadosAprobacion
                                  ]}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </TablaColumnas>
        ) : (
          <p>Sin órdenes en esta página.</p>
        )}
        {!ordenes.error && (pagina > 1 || ordenes.data.length > 30) && (
          <nav
            aria-label="Páginas de órdenes"
            className="flex flex-wrap gap-3 mt-4"
          >
            {pagina > 1 && (
              <Link
                className="btn btn-outline"
                href={`/sistema/compras?pagina=${pagina - 1}&${conFiltros}`}
              >
                Anterior
              </Link>
            )}
            {ordenes.data.length > 30 && (
              <Link
                className="btn btn-outline"
                href={`/sistema/compras?pagina=${pagina + 1}&${conFiltros}`}
              >
                Siguiente
              </Link>
            )}
          </nav>
        )}
      </section>
    </>
  );
}
