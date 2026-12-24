import { randomUUID } from "node:crypto";
import Link from "next/link";
import { Plus } from "lucide-react";
import { z } from "zod";
import { Desplegable, FilaEditable } from "@/components/sistema/desplegable";
import { requireAccess } from "@/lib/sistema/auth";
import { dateTime, sol } from "@/lib/sistema/taller";
import { type Articulo, FormularioArticulo } from "./formulario";
import { TablaCatalogo } from "./tabla";

const POR_PAGINA = 30;

const fila = z.object({
  id: z.string(),
  nombre: z.string(),
  categoria: z.string(),
  marca: z.string(),
  descripcion: z.string(),
  unidad: z.string(),
  tipo: z.enum(["almacenable", "servicio"]),
  activo: z.boolean(),
  costo: z.coerce.number().nullable(),
  precio_minorista: z.coerce.number().nullable(),
  sku: z.string().nullable(),
  codigo_barras: z.string().nullable(),
  total: z.coerce.number(),
  unidad_sunat: z.string().nullable().default(null),
  stock_minimo: z.coerce.number().nullable().default(null),
  stock_maximo: z.coerce.number().nullable().default(null),
  ubicacion: z.string().nullable().default(null),
  permite_negativo: z.boolean().default(false),
});

const costoProveedor = z.object({
  producto: z.string(),
  proveedor: z.string(),
  costo: z.coerce.number(),
  fecha: z.string(),
  compra: z.coerce.number(),
  compras: z.coerce.number(),
});

export type FiltrosMaestro = {
  q?: string;
  pagina?: string;
  creado?: string;
  vista?: string;
};

export async function MaestroArticulos({
  tipo,
  filtros,
}: {
  tipo: "almacenable" | "servicio";
  filtros: FiltrosMaestro;
}) {
  const { client, profile } = await requireAccess();
  const admin = profile.rol === "admin";
  const servicio = tipo === "servicio";
  const ruta = servicio ? "/sistema/servicios" : "/sistema/productos";
  const enTabla = filtros.vista === "tabla";
  const termino = z
    .string()
    .trim()
    .max(80)
    .catch("")
    .parse(filtros.q ?? "");
  const pagina = z.coerce
    .number()
    .int()
    .min(1)
    .max(10000)
    .catch(1)
    .parse(filtros.pagina);
  const { data, error } = await client.rpc("listar_productos_erp", {
    p_tipo: tipo,
    p_termino: termino,
    p_limite: POR_PAGINA,
    p_desde: (pagina - 1) * POR_PAGINA,
  });
  const filas = z.array(fila).safeParse(data);
  // PT-11.4: categorías del catálogo como sugerencias; el campo sigue aceptando otra.
  const catalogo = await client.rpc("categorias_producto_erp");
  const categorias = z
    .array(z.object({ nombre: z.string(), activo: z.boolean() }))
    .catch([])
    .parse(catalogo.data)
    .filter((c) => c.activo)
    .map((c) => c.nombre);
  const total = filas.success ? (filas.data[0]?.total ?? 0) : 0;
  const articulos: Articulo[] = filas.success
    ? filas.data.map((item) => ({
        id: item.id,
        tipo: item.tipo,
        nombre: item.nombre,
        categoria: item.categoria,
        marca: item.marca,
        descripcion: item.descripcion,
        unidad: item.unidad,
        sku: item.sku,
        codigo_barras: item.codigo_barras,
        costo: item.costo,
        precio_minorista: item.precio_minorista,
        activo: item.activo,
        unidad_sunat: item.unidad_sunat,
        stock_minimo: item.stock_minimo,
        stock_maximo: item.stock_maximo,
        ubicacion: item.ubicacion,
        permite_negativo: item.permite_negativo,
      }))
    : [];
  // Último costo por proveedor (PT-08.4): una sola consulta para la página visible.
  const historial =
    admin && !servicio && articulos.length
      ? await client.rpc("historial_costos_erp", {
          p_productos: articulos.map((item) => item.id),
        })
      : null;
  const costos = z.array(costoProveedor).safeParse(historial?.data ?? []);
  const costosDe = (producto: string) =>
    costos.success
      ? costos.data.filter((item) => item.producto === producto)
      : [];
  const enlace = (n: number) =>
    `${ruta}?${new URLSearchParams({ ...(termino ? { q: termino } : {}), pagina: String(n) })}`;
  const vacio: Articulo = {
    id: `prd-${randomUUID()}`,
    tipo,
    nombre: "",
    categoria: "",
    marca: "",
    descripcion: "",
    unidad: "",
    sku: null,
    codigo_barras: null,
    costo: null,
    precio_minorista: null,
    activo: true,
    unidad_sunat: null,
    stock_minimo: null,
    stock_maximo: null,
    ubicacion: null,
    permite_negativo: false,
  };

  return (
    <>
      {filtros.creado && (
        <p className="erp-notice" role="status">
          {servicio ? "Servicio registrado." : "Producto registrado."}
        </p>
      )}
      {admin && (
        <Desplegable
          // Clave nueva en cada carga: tras registrar, el formulario vuelve cerrado y vacío.
          key={vacio.id}
          primario
          panel
          etiqueta={
            <>
              <Plus size={18} aria-hidden="true" />
              {servicio ? "Nuevo servicio" : "Nuevo producto"}
            </>
          }
          etiquetaAbierta="Cancelar"
        >
          <h2>{servicio ? "Registrar servicio" : "Registrar producto"}</h2>
          <FormularioArticulo articulo={vacio} nuevo categorias={categorias} />
        </Desplegable>
      )}
      <section className="erp-panel erp-card">
        <h2>
          {servicio
            ? "Catálogo de servicios"
            : "Catálogo de repuestos e insumos"}
        </h2>
        <form className="erp-form erp-fields" action={ruta} method="get">
          <label>
            {servicio ? "Nombre o categoría" : "Nombre, marca, SKU o código"}
            <input
              name="q"
              type="search"
              maxLength={80}
              defaultValue={termino}
            />
          </label>
          {enTabla && <input type="hidden" name="vista" value="tabla" />}
          <div>
            <button className="btn">Buscar</button>
          </div>
        </form>
        <div className="flex flex-wrap gap-2">
          <Link
            className="btn btn-outline"
            href={`${ruta}?${new URLSearchParams({ ...(termino ? { q: termino } : {}), ...(enTabla ? {} : { vista: "tabla" }) })}`}
          >
            {enTabla ? "Ver como lista para editar" : "Ver como tabla"}
          </Link>
          <a
            className="btn btn-outline"
            href={
              "/sistema/productos/excel?" +
              new URLSearchParams({ tipo, q: termino })
            }
          >
            Exportar catálogo a Excel
          </a>
          <Link
            className="btn btn-outline"
            href={servicio ? "/sistema/productos" : "/sistema/servicios"}
          >
            {servicio ? "Ver repuestos" : "Ver servicios"}
          </Link>
        </div>
        {enTabla ? (
          <TablaCatalogo tipo={tipo} termino={termino} />
        ) : error || !filas.success ? (
          <p role="alert">
            No se pudo cargar el catálogo. Si el error continúa, revisa en
            Diagnóstico que las migraciones estén aplicadas.
          </p>
        ) : articulos.length ? (
          <>
            <p>
              {total} {total === 1 ? "resultado" : "resultados"}
              {termino && <> para «{termino}»</>}.
            </p>
            <ul className="erp-filas">
              {articulos.map((articulo) => (
                <li key={articulo.id}>
                  <FilaEditable
                    etiqueta={admin ? "Editar" : "Ver detalle"}
                    datos={
                      <>
                        <span className="font-semibold">{articulo.nombre}</span>
                        {!articulo.activo && " · Inactivo"}
                        <span className="erp-muted text-sm block">
                          {[
                            articulo.marca,
                            articulo.categoria,
                            articulo.sku,
                            articulo.precio_minorista != null
                              ? sol.format(articulo.precio_minorista)
                              : "Sin precio",
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </>
                    }
                  >
                    {admin ? (
                      <>
                        <FormularioArticulo
                          articulo={articulo}
                          nuevo={false}
                          categorias={categorias}
                        />
                        {!servicio && (
                          <div className="mt-4">
                            <h3 className="font-semibold">
                              Último costo por proveedor
                            </h3>
                            {historial?.error || !costos.success ? (
                              <p role="alert">
                                No se pudo consultar el historial de costos.
                              </p>
                            ) : costosDe(articulo.id).length ? (
                              <ul className="text-sm space-y-1">
                                {costosDe(articulo.id).map((item) => (
                                  <li key={item.proveedor + item.compra}>
                                    {item.proveedor} ·{" "}
                                    <strong>{sol.format(item.costo)}</strong> ·
                                    OC-{item.compra} del{" "}
                                    {dateTime.format(new Date(item.fecha))}
                                    {item.compras > 1 &&
                                      ` · ${item.compras} compras`}
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <p className="erp-muted text-sm">
                                Aún no hay compras recibidas de este producto.
                              </p>
                            )}
                          </div>
                        )}
                      </>
                    ) : (
                      <p>
                        {articulo.descripcion || "Sin descripción."} Unidad:{" "}
                        {articulo.unidad}
                        {articulo.codigo_barras &&
                          ` · Código: ${articulo.codigo_barras}`}
                        .
                      </p>
                    )}
                  </FilaEditable>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p>
            {termino
              ? "No hay coincidencias para esa búsqueda."
              : servicio
                ? "Aún no hay servicios registrados."
                : "Aún no hay productos registrados."}
          </p>
        )}
        {!enTabla && (pagina > 1 || pagina * POR_PAGINA < total) && (
          <nav
            aria-label="Páginas del catálogo"
            className="flex flex-wrap gap-3 mt-4"
          >
            {pagina > 1 && (
              <Link className="btn btn-outline" href={enlace(pagina - 1)}>
                Anterior
              </Link>
            )}
            {pagina * POR_PAGINA < total && (
              <Link className="btn btn-outline" href={enlace(pagina + 1)}>
                Siguiente
              </Link>
            )}
          </nav>
        )}
      </section>
    </>
  );
}
