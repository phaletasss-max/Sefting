import { randomUUID } from "node:crypto";
import Link from "next/link";
import { Plus } from "lucide-react";
import { z } from "zod";
import { Desplegable } from "@/components/sistema/desplegable";
import { requireAccess } from "@/lib/sistema/auth";
import {
  type Almacen,
  EstadoAlmacenBoton,
  FormularioAlmacen,
} from "./formularios";

const cantidad = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 4 });
const fila = z.object({
  id: z.string(),
  codigo: z.string(),
  nombre: z.string(),
  sede_id: z.string().nullable(),
  sede: z.string().nullable(),
  responsable_id: z.string().nullable(),
  responsable: z.string().nullable(),
  activo: z.boolean(),
  productos: z.coerce.number(),
  unidades: z.coerce.number(),
});

export default async function Almacenes() {
  const { client } = await requireAccess(true);
  const [almacenes, sedes, perfiles] = await Promise.all([
    client.rpc("listar_almacenes_erp"),
    client.from("sedes").select("id,nombre").eq("activo", true).order("nombre"),
    client
      .from("perfiles")
      .select("id,nombre")
      .eq("activo", true)
      .order("nombre")
      .limit(200),
  ]);
  const filas = z.array(fila).safeParse(almacenes.data);
  const opcionesSede = (sedes.data ?? []) as { id: string; nombre: string }[];
  const opcionesResponsable = (perfiles.data ?? []) as {
    id: string;
    nombre: string;
  }[];
  const vacio: Almacen = {
    id: randomUUID(),
    codigo: "",
    nombre: "",
    sede_id: null,
    responsable_id: null,
    activo: true,
  };
  return (
    <>
      <Link className="underline" href="/sistema/inventario">
        Volver a existencias
      </Link>
      <header className="erp-section-header">
        <h1>Almacenes</h1>
      </header>
      <p className="erp-muted">
        Los almacenes activos aparecen en compras, ventas, ajustes y
        transferencias. Un almacén con stock no se puede desactivar.
      </p>
      <Desplegable
        key={vacio.id}
        primario
        panel
        etiqueta={
          <>
            <Plus size={18} aria-hidden="true" />
            Nuevo almacén
          </>
        }
        etiquetaAbierta="Cancelar"
      >
        <h2>Registrar almacén</h2>
        <FormularioAlmacen
          almacen={vacio}
          nuevo
          sedes={opcionesSede}
          responsables={opcionesResponsable}
        />
      </Desplegable>
      <section className="erp-panel erp-card">
        {almacenes.error || !filas.success ? (
          <p className="erp-notice" role="alert">
            No se pudieron consultar los almacenes.
          </p>
        ) : (
          <div className="erp-table-wrap">
            <table className="erp-table">
              <thead>
                <tr>
                  <th scope="col">Almacén</th>
                  <th scope="col">Sede</th>
                  <th scope="col">Responsable</th>
                  <th scope="col">Stock</th>
                  <th scope="col">Estado</th>
                  <th scope="col">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {filas.data.map((almacen) => (
                  <tr key={almacen.id}>
                    <td>
                      {almacen.nombre}
                      <br />
                      <span className="erp-muted">{almacen.codigo}</span>
                    </td>
                    <td>{almacen.sede ?? "—"}</td>
                    <td>{almacen.responsable ?? "—"}</td>
                    <td>
                      {almacen.productos} repuestos ·{" "}
                      {cantidad.format(almacen.unidades)} unidades
                    </td>
                    <td>{almacen.activo ? "Activo" : "Inactivo"}</td>
                    <td>
                      <Desplegable
                        etiqueta="Editar"
                        className="erp-desplegable-compacto"
                      >
                        <FormularioAlmacen
                          almacen={almacen}
                          nuevo={false}
                          sedes={opcionesSede}
                          responsables={opcionesResponsable}
                        />
                      </Desplegable>
                      <EstadoAlmacenBoton almacen={almacen} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
