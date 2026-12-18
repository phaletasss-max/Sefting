import Link from "next/link";
import { Desplegable } from "@/components/sistema/desplegable";
import { requireAccess } from "@/lib/sistema/auth";
import { dateTime } from "@/lib/sistema/taller";
import {
  descripcionInterruptor,
  interruptores,
  nombresInterruptor,
} from "./datos";
import { CambiarInterruptor } from "./formulario";

export default async function Interruptores() {
  const { client } = await requireAccess(true);
  const r = await client.rpc("interruptores_erp");
  const datos = interruptores.safeParse(r.data);
  return (
    <>
      <p className="erp-label">CONFIGURACIÓN</p>
      <h1>Interruptores operativos</h1>
      <Link className="underline" href="/sistema/configuracion">
        Volver a configuración
      </Link>
      <p className="erp-muted">
        Funciones que nacen apagadas porque mueven dinero o stock de forma
        delicada. Habilítalas cuando el taller las haya revisado; cada cambio
        pide un motivo y queda registrado.
      </p>
      {!datos.success ? (
        <p className="erp-notice" role="alert">
          No se pudieron leer los interruptores. Si la migración 20261218100000
          aún no se aplicó en la base, pide que se aplique.
        </p>
      ) : (
        <>
          <div className="erp-grid">
            {nombresInterruptor.map((n) => {
              const d = descripcionInterruptor[n];
              const activo = datos.data[n];
              return (
                <section key={n} className="erp-card">
                  <h2>
                    {d.titulo}{" "}
                    <span className="erp-etiqueta">
                      {activo ? "Habilitado" : "Deshabilitado"}
                    </span>
                  </h2>
                  <p>{d.detalle}</p>
                  <p className="erp-muted text-sm">
                    Antes de habilitar: {d.antes}
                  </p>
                  <Desplegable etiqueta={activo ? "Deshabilitar" : "Habilitar"}>
                    <CambiarInterruptor
                      interruptor={n}
                      habilitado={activo}
                      bloqueado={
                        d.depende && !datos.data[d.depende]
                          ? "Primero habilita las devoluciones parciales."
                          : undefined
                      }
                    />
                  </Desplegable>
                </section>
              );
            })}
          </div>
          <h2>Historial de cambios</h2>
          {datos.data.historial.length === 0 ? (
            <p className="erp-muted">Todavía no hay cambios registrados.</p>
          ) : (
            <div className="erp-table-wrap">
              <table className="erp-table">
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Función</th>
                    <th>Cambio</th>
                    <th>Motivo</th>
                    <th>Por</th>
                  </tr>
                </thead>
                <tbody>
                  {datos.data.historial.map((h, i) => (
                    <tr key={i}>
                      <td>{dateTime.format(new Date(h.registrado))}</td>
                      <td>{descripcionInterruptor[h.interruptor].titulo}</td>
                      <td>{h.habilitado ? "Habilitó" : "Deshabilitó"}</td>
                      <td>{h.motivo}</td>
                      <td>{h.por}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </>
  );
}
