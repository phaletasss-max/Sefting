import { randomUUID } from "node:crypto";
import Link from "next/link";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { sedeFila, bahiaFila } from "@/lib/sistema/ubicaciones";
import { Desplegable } from "@/components/sistema/desplegable";
import { FormularioUbicacion } from "./formulario";

export default async function Ubicaciones() {
  const { client } = await requireAccess(true);
  const [s, b] = await Promise.all([
    client.from("sedes").select("id,nombre,activo").order("nombre"),
    client.from("bahias").select("id,nombre,activo,orden,exclusiva").order("orden").order("nombre"),
  ]);
  const sedes = z.array(sedeFila).safeParse(s.data);
  const bahias = z.array(bahiaFila).safeParse(b.data);
  return (
    <>
      <Link className="underline" href="/sistema/configuracion">Volver a configuración</Link>
      <h1>Sedes, almacenes y bahías</h1>
      <p className="erp-muted">Las ubicaciones conservan su historial. Libera las asignaciones antes de desactivar.</p>
      <Link className="btn btn-outline" href="/sistema/inventario/almacenes">Administrar almacenes</Link>
      <section className="erp-panel erp-card">
        <h2>Sedes</h2>
        {s.error || !sedes.success ? (
          <p role="alert" className="erp-notice">No se pudieron consultar las sedes.</p>
        ) : (
          <>
            <Desplegable etiqueta="Nueva sede">
              <FormularioUbicacion tipo="sede" ubicacion={{ id: randomUUID(), nombre: "", activo: true }} />
            </Desplegable>
            {sedes.data.map((sede) => (
              <Desplegable key={sede.id} etiqueta={sede.nombre + (sede.activo ? "" : " (inactiva)")}>
                <FormularioUbicacion tipo="sede" ubicacion={sede} />
              </Desplegable>
            ))}
          </>
        )}
      </section>
      <section className="erp-panel erp-card">
        <h2>Bahías de taller</h2>
        {b.error || !bahias.success ? (
          <p role="alert" className="erp-notice">No se pudieron consultar las bahías. Verifica las migraciones.</p>
        ) : (
          <>
            <Desplegable etiqueta="Nueva bahía">
              <FormularioUbicacion tipo="bahia" ubicacion={{ id: randomUUID(), nombre: "", activo: true, exclusiva: true, orden: 1000 }} />
            </Desplegable>
            {bahias.data.map((bahia) => (
              <Desplegable key={bahia.id} etiqueta={bahia.nombre + (bahia.activo ? "" : " (inactiva)")}>
                <FormularioUbicacion tipo="bahia" ubicacion={bahia} />
              </Desplegable>
            ))}
          </>
        )}
      </section>
    </>
  );
}
