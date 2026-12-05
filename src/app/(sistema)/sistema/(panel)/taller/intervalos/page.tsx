import Link from "next/link";
import { Desplegable } from "@/components/sistema/desplegable";
import { requireAccess } from "@/lib/sistema/auth";
import { FormularioIntervalo, type Intervalo } from "./formulario";

/** Intervalos de mantenimiento por servicio (PT-17.1): base de la propuesta al entregar. */
export default async function Intervalos() {
  const { client } = await requireAccess(true);
  const { data, error } = await client
    .from("intervalos_mantenimiento")
    .select("id,servicio,palabra_clave,km,meses,activo")
    .order("activo", { ascending: false })
    .order("servicio");
  const lista = (data ?? []) as Intervalo[];
  return (
    <>
      <Link href="/sistema/taller" className="underline">
        Taller y vehículos
      </Link>
      <p className="erp-label">CONFIGURACIÓN</p>
      <h1>Intervalos de mantenimiento</h1>
      <p className="erp-muted">
        Al registrar la salida se propone el siguiente mantenimiento cuando la
        palabra clave aparece en la orden de trabajo o en la cotización aprobada
        de la visita. Si coinciden varios, se usa el intervalo más corto.
      </p>
      {error && (
        <p role="alert" className="erp-notice">
          No se pudieron consultar los intervalos.
        </p>
      )}
      <section className="erp-panel erp-card">
        <h2>Servicios con intervalo</h2>
        {lista.length ? (
          <ul className="space-y-3">
            {lista.map((i) => (
              <li key={i.id}>
                <strong>{i.servicio}</strong> · «{i.palabra_clave}» ·{" "}
                {[
                  i.km && `cada ${i.km.toLocaleString("es-PE")} km`,
                  i.meses && `cada ${i.meses} meses`,
                ]
                  .filter(Boolean)
                  .join(" o ")}
                {!i.activo && <span className="erp-muted"> · inactivo</span>}
                <Desplegable etiqueta="Editar" etiquetaAbierta="Cerrar">
                  <FormularioIntervalo intervalo={i} />
                </Desplegable>
              </li>
            ))}
          </ul>
        ) : (
          <p>Sin intervalos registrados.</p>
        )}
      </section>
      <Desplegable
        etiqueta="Agregar intervalo"
        etiquetaAbierta="Cancelar"
        panel
      >
        <h2>Agregar intervalo</h2>
        <FormularioIntervalo />
      </Desplegable>
    </>
  );
}
