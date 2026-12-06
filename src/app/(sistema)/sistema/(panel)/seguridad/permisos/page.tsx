import Link from "next/link";
import { Desplegable } from "@/components/sistema/desplegable";
import { requireAccess } from "@/lib/sistema/auth";
import { accionPermisos, matrizPermisos } from "@/lib/sistema/permisos";
import { dateTime } from "@/lib/sistema/taller";
import { FormularioPermiso } from "./formulario";

export default async function Permisos() {
  const { client } = await requireAccess(true);
  const { data, error } = await client.rpc("permisos_erp");
  const matriz = matrizPermisos.safeParse(data);
  if (error || !matriz.success)
    return (
      <>
        <p className="erp-label">SISTEMA</p>
        <h1>Permisos por acción</h1>
        <p className="erp-notice" role="alert">
          No se pudo leer la matriz de permisos. Si la migración de permisos aún
          no se aplicó en la base, pide que se aplique.
        </p>
      </>
    );
  const { roles, acciones, historial } = matriz.data;
  const nombreRol = new Map(roles.map((rol) => [rol.codigo, rol.nombre]));
  const descripcion = new Map(acciones.map((a) => [a.codigo, a.descripcion]));
  return (
    <>
      <p className="erp-label">SISTEMA</p>
      <h1>Permisos por acción</h1>
      <Link className="underline" href="/sistema/seguridad">
        Volver a seguridad
      </Link>
      <p className="erp-muted">
        Qué rol puede hacer cada acción sensible. Un cambio rige desde la
        siguiente operación y queda en el historial con su motivo. Los intentos
        sin permiso quedan en la auditoría.
      </p>
      <section className="erp-panel erp-card">
        <div className="erp-table-wrap">
          <table className="erp-table">
            <thead>
              <tr>
                <th scope="col">Acción</th>
                {roles.map((rol) => (
                  <th scope="col" key={rol.codigo}>
                    {rol.nombre}
                  </th>
                ))}
                <th scope="col">Cambiar</th>
              </tr>
            </thead>
            <tbody>
              {acciones.map((accion) => (
                <tr key={accion.codigo}>
                  <td>
                    {accion.descripcion}
                    <br />
                    <span className="erp-muted">
                      {accion.modulo} · {accion.codigo}
                    </span>
                  </td>
                  {roles.map((rol) => {
                    const si = accion.roles.includes(rol.codigo);
                    return (
                      <td key={rol.codigo}>
                        <span aria-hidden="true">{si ? "✓" : "—"}</span>
                        <span className="sr-only">
                          {si ? "Permitido" : "Sin permiso"}
                        </span>
                      </td>
                    );
                  })}
                  <td>
                    {accion.codigo === accionPermisos ? (
                      <span className="erp-muted">Solo administrador</span>
                    ) : !accion.conectada ? (
                      <span className="erp-muted">
                        Rol fijo por ahora: se podrá cambiar cuando su módulo
                        use la matriz
                      </span>
                    ) : (
                      <Desplegable
                        etiqueta="Editar"
                        className="erp-desplegable-compacto"
                      >
                        <FormularioPermiso
                          accion={accion.codigo}
                          roles={roles}
                          permitidos={accion.roles}
                        />
                      </Desplegable>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="erp-panel erp-card">
        <h2>Historial de cambios</h2>
        {historial.length ? (
          <ul>
            {historial.map((cambio) => (
              <li key={`${cambio.fecha}-${cambio.rol}-${cambio.accion}`}>
                {dateTime.format(new Date(cambio.fecha))} · {cambio.usuario}{" "}
                {cambio.despues ? "dio" : "quitó"} a{" "}
                {nombreRol.get(cambio.rol) ?? cambio.rol}:{" "}
                {descripcion.get(cambio.accion) ?? cambio.accion}. Motivo:{" "}
                {cambio.motivo}
              </li>
            ))}
          </ul>
        ) : (
          <p>Todavía no hay cambios: rigen los permisos de siempre.</p>
        )}
      </section>
    </>
  );
}
