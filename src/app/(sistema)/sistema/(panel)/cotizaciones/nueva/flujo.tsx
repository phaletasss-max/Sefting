"use client";
import { useState } from "react";
import {
  crearVersion,
  estadoEn,
  mediosAprobacion,
  resumenComercial,
  transicion,
  validarBorrador,
  type AccionComercial,
  type BorradorComercial,
  type VersionComercial,
} from "@/lib/sistema/cotizacion-flujo";
import { estimarCotizacion } from "@/lib/sistema/cotizaciones-borrador";
const dinero = (n: number) => "S/ " + (n / 100).toFixed(2);
export function FlujoCotizacion({ datos }: { datos: BorradorComercial }) {
  const [versiones, setVersiones] = useState<VersionComercial[]>([]),
    [error, setError] = useState(""),
    [nombre, setNombre] = useState(""),
    [medio, setMedio] = useState("firma"),
    [motivo, setMotivo] = useState(""),
    [dias, setDias] = useState(0);
  const ahora = (versiones[0]?.creada ?? 0) + dias * 86400000,
    v = versiones.at(-1),
    estado = v ? estadoEn(v, ahora) : null;
  const resumen = resumenComercial(versiones, ahora);
  function aplicar(a: AccionComercial) {
    const r = transicion(versiones, a, ahora);
    if (r.ok) {
      setVersiones(r.versiones);
      setError("");
    } else setError(r.error);
  }
  const importe = v ? estimarCotizacion(v.datos.lineas, v.datos.tasa) : null;
  return (
    <section className="erp-panel erp-card grid gap-3">
      <h2>Simulación del ciclo comercial</h2>
      <p className="erp-notice">
        Solo memoria de esta pantalla. No envía mensajes, registra aprobaciones,
        crea ventas, órdenes ni reserva stock. El editor sigue siendo una mesa
        de trabajo; cada versión conserva su propia copia.
      </p>
      {!v ? (
        <button
          type="button"
          className="btn"
          disabled={!validarBorrador(datos)}
          onClick={() => {
            try {
              setVersiones([crearVersion(datos, 1, Date.now())]);
              setError("");
            } catch {
              setError("Completa el editor.");
            }
          }}
        >
          Crear versión local de prueba
        </button>
      ) : (
        <>
          <div className="flex flex-wrap gap-3">
            <strong>
              Versión {v.numero} · {estado}
            </strong>
            <span>{importe ? dinero(importe.total) : "—"}</span>
            <span>Cliente: {v.datos.cliente}</span>
          </div>
          <p>Avance simulado de tiempo: {dias} días.</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-outline"
              disabled={dias >= 3660}
              onClick={() => setDias((n) => n + 1)}
            >
              Avanzar un día de prueba
            </button>
            {estado === "borrador" && (
              <>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => aplicar({ tipo: "guardar", datos })}
                >
                  Actualizar versión con editor
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => aplicar({ tipo: "enviar" })}
                >
                  Simular envío de versión
                </button>
              </>
            )}
            {(estado === "enviada" || estado === "vencida") && (
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => aplicar({ tipo: "renovar", datos })}
              >
                Nueva versión desde editor
              </button>
            )}
            {estado === "vencida" && v.estado !== "vencida" && (
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => aplicar({ tipo: "vencer" })}
              >
                Registrar vencimiento simulado
              </button>
            )}
            {estado === "aprobada" && (
              <button
                type="button"
                className="btn"
                onClick={() => aplicar({ tipo: "convertir" })}
              >
                Simular conversión
              </button>
            )}
          </div>
          {estado === "enviada" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="erp-panel grid gap-2">
                <h3>Aprobación de prueba</h3>
                <label>
                  Nombre ficticio
                  <input
                    maxLength={120}
                    value={nombre}
                    onChange={(e) => setNombre(e.target.value)}
                  />
                </label>
                <label>
                  Medio
                  <select
                    value={medio}
                    onChange={(e) => setMedio(e.target.value)}
                  >
                    {mediosAprobacion.map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="btn"
                  onClick={() => aplicar({ tipo: "aprobar", nombre, medio })}
                >
                  Simular aprobación
                </button>
              </div>
              <div className="erp-panel grid gap-2">
                <h3>Rechazo de prueba</h3>
                <label>
                  Motivo
                  <textarea
                    maxLength={240}
                    value={motivo}
                    onChange={(e) => setMotivo(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => aplicar({ tipo: "rechazar", motivo })}
                >
                  Simular rechazo
                </button>
              </div>
            </div>
          )}
          {v.conversion && (
            <p role="status">
              Conversión de prueba a {v.conversion.destino}:{" "}
              {dinero(v.conversion.total)}. No se ha creado ninguna operación
              real.
            </p>
          )}
          <h3>Historial local de versiones</h3>
          <div className="erp-table-wrap">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>Versión</th>
                  <th>Estado</th>
                  <th>Cliente</th>
                  <th>Total estimado</th>
                  <th>Detalle</th>
                </tr>
              </thead>
              <tbody>
                {versiones.map((x) => (
                  <tr key={x.numero}>
                    <td>{x.numero}</td>
                    <td>{estadoEn(x, ahora)}</td>
                    <td>{x.datos.cliente}</td>
                    <td>
                      {dinero(
                        estimarCotizacion(x.datos.lineas, x.datos.tasa)
                          ?.total ?? 0,
                      )}
                    </td>
                    <td>
                      <details>
                        <summary>Ver versión</summary>
                        {x.datos.lineas.map((l, i) => (
                          <p key={i}>
                            {l.cantidad} {l.unidad} · {l.descripcion} ·{" "}
                            {l.precio}
                          </p>
                        ))}
                        {x.aprobacion && (
                          <p>
                            {x.aprobacion.nombre} · {x.aprobacion.medio}
                          </p>
                        )}
                        {x.motivo && <p>{x.motivo}</p>}
                      </details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => {
              setVersiones([]);
              setDias(0);
              setError("");
              setNombre("");
              setMotivo("");
            }}
          >
            Reiniciar simulación
          </button>
        </>
      )}
      {error && (
        <p role="alert" className="erp-notice">
          {error}
        </p>
      )}
      <h3>Indicadores de esta simulación (no comerciales)</h3>
      <dl className="grid grid-cols-2 gap-2">
        <dt>Versiones enviadas</dt>
        <dd>{resumen.enviadas}</dd>
        <dt>Aprobación</dt>
        <dd>
          {resumen.tasa === null ? "Sin datos" : resumen.tasa.toFixed(1) + " %"}
        </dd>
        <dt>Respuesta promedio</dt>
        <dd>
          {resumen.promedioHoras === null
            ? "Sin datos"
            : resumen.promedioHoras.toFixed(1) + " h"}
        </dd>
        <dt>Por vencer en 24 h</dt>
        <dd>{resumen.porVencer}</dd>
      </dl>
    </section>
  );
}
