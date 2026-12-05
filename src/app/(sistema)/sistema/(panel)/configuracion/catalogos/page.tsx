import Link from "next/link";
import { z } from "zod";
import { Desplegable } from "@/components/sistema/desplegable";
import { requireAccess } from "@/lib/sistema/auth";
import {
  plantillasChecklist,
  puntosChecklist,
  type PlantillaChecklist,
} from "@/lib/sistema/catalogos";
import { sol } from "@/lib/sistema/taller";
import {
  FormularioCategoria,
  FormularioPunto,
  FormularioServicio,
} from "./formularios";

const servicios = z.array(
  z.object({
    id: z.string(),
    nombre: z.string(),
    categoria: z.string(),
    precio: z.coerce.number().nullable(),
    minutos: z.number().nullable(),
    activo: z.boolean(),
  }),
);
const categorias = z.array(
  z.object({
    id: z.string(),
    nombre: z.string(),
    activo: z.boolean(),
    productos: z.number(),
  }),
);

export default async function Catalogos({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { client } = await requireAccess(true);
  const { q = "" } = await searchParams;
  const termino = q.trim().toLowerCase().slice(0, 60);
  const [revision, calidad, srv, cat] = await Promise.all([
    puntosChecklist(client, "revision_acta"),
    puntosChecklist(client, "control_calidad"),
    client.rpc("servicios_catalogo_erp"),
    client.rpc("categorias_producto_erp"),
  ]);
  const listaServicios = servicios.safeParse(srv.data);
  const listaCategorias = categorias.safeParse(cat.data);
  const filtrados = (listaServicios.success ? listaServicios.data : []).filter(
    (s) =>
      !termino ||
      s.nombre.toLowerCase().includes(termino) ||
      s.categoria.toLowerCase().includes(termino),
  );
  const listas: [PlantillaChecklist, typeof revision][] = [
    ["revision_acta", revision],
    ["control_calidad", calidad],
  ];
  return (
    <>
      <p className="erp-label">CONFIGURACIÓN</p>
      <h1>Catálogos</h1>
      <Link className="underline" href="/sistema/configuracion">
        Volver a configuración
      </Link>
      {(srv.error || cat.error || !listaServicios.success) && (
        <p className="erp-notice" role="alert">
          No se pudieron leer los catálogos. Si la migración de catálogos aún no
          se aplicó en la base, pide que se aplique.
        </p>
      )}

      <h2>Listas de control</h2>
      {listas.map(([plantilla, puntos]) => (
        <section key={plantilla} className="erp-card erp-panel">
          <h3>{plantillasChecklist[plantilla]}</h3>
          {plantilla === "revision_acta" && (
            <p className="erp-muted">
              Los 13 puntos base son fijos. Los que agregues aparecen en el
              formulario y en el PDF de las actas nuevas.
            </p>
          )}
          {puntos.length ? (
            <div className="erp-table-wrap">
              <table className="erp-table">
                <thead>
                  <tr>
                    <th scope="col">Orden</th>
                    <th scope="col">Punto</th>
                    <th scope="col">Estado</th>
                    <th scope="col">Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {puntos.map((p) => (
                    <tr key={p.id}>
                      <td>{p.orden}</td>
                      <td>{p.etiqueta}</td>
                      <td>
                        {p.base ? "Base" : p.activo ? "Activo" : "Inactivo"}
                      </td>
                      <td>
                        {!p.base && (
                          <Desplegable etiqueta="Editar">
                            <FormularioPunto plantilla={plantilla} punto={p} />
                          </Desplegable>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="erp-muted">Aún no hay puntos en esta lista.</p>
          )}
          <Desplegable etiqueta="Agregar punto" primario>
            <FormularioPunto plantilla={plantilla} />
          </Desplegable>
        </section>
      ))}

      <h2>Servicios: precio y tiempo estándar</h2>
      <section className="erp-card erp-panel">
        <form className="erp-form" method="get">
          <label>
            Buscar servicio o categoría{" "}
            <input name="q" defaultValue={q} maxLength={60} />
          </label>
          <div className="flex gap-2">
            <button className="btn btn-outline">Buscar</button>
          </div>
        </form>
        <p className="erp-muted">
          Para crear un servicio o cambiar su nombre, ve a{" "}
          <Link className="underline" href="/sistema/servicios">
            Servicios
          </Link>
          .
        </p>
        <div className="erp-table-wrap">
          <table className="erp-table">
            <thead>
              <tr>
                <th scope="col">Servicio</th>
                <th scope="col">Categoría</th>
                <th scope="col">Precio</th>
                <th scope="col">Tiempo estándar</th>
                <th scope="col">Acción</th>
              </tr>
            </thead>
            <tbody>
              {filtrados.slice(0, 200).map((s) => (
                <tr key={s.id}>
                  <td>
                    {s.nombre}
                    {!s.activo && " (inactivo)"}
                  </td>
                  <td>{s.categoria}</td>
                  <td>{s.precio === null ? "—" : sol.format(s.precio)}</td>
                  <td>{s.minutos === null ? "—" : `${s.minutos} min`}</td>
                  <td>
                    <Desplegable etiqueta="Editar">
                      <FormularioServicio servicio={s} />
                    </Desplegable>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {filtrados.length > 200 && (
          <p className="erp-muted">
            Se muestran 200 de {filtrados.length}: usa la búsqueda.
          </p>
        )}
      </section>

      <h2>Categorías de productos</h2>
      <section className="erp-card erp-panel">
        <div className="erp-table-wrap">
          <table className="erp-table">
            <thead>
              <tr>
                <th scope="col">Categoría</th>
                <th scope="col">Artículos</th>
                <th scope="col">Estado</th>
                <th scope="col">Acción</th>
              </tr>
            </thead>
            <tbody>
              {(listaCategorias.success ? listaCategorias.data : []).map(
                (c) => (
                  <tr key={c.id}>
                    <td>{c.nombre}</td>
                    <td>{c.productos}</td>
                    <td>{c.activo ? "Activa" : "Inactiva"}</td>
                    <td>
                      <Desplegable etiqueta="Editar">
                        <FormularioCategoria categoria={c} />
                      </Desplegable>
                    </td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
        <Desplegable etiqueta="Agregar categoría" primario>
          <FormularioCategoria />
        </Desplegable>
      </section>
    </>
  );
}
