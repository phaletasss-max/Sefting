"use client";
import { useState } from "react";
import {
  calcularArqueo,
  denominaciones,
  etiquetaDiferencia,
  validarArqueo,
  type Conteo,
} from "@/lib/sistema/arqueo-caja";
const sol = (n: number) =>
  new Intl.NumberFormat("es-PE", { style: "currency", currency: "PEN" }).format(
    n / 100,
  );
export function ArqueoBorrador({ esperado }: { esperado: number }) {
  const [conteo, setConteo] = useState<Conteo>({}),
    [motivo, setMotivo] = useState(""),
    [error, setError] = useState(""),
    [confirmado, setConfirmado] = useState(false);
  const r = calcularArqueo(conteo, esperado);
  function imprimir() {
    const v = validarArqueo(conteo, esperado, motivo);
    if (!v.ok) {
      setError(v.error);
      return;
    }
    setError("");
    setConfirmado(true);
  }
  return (
    <section className="erp-panel erp-card grid gap-3">
      <h2>Conteo por denominación (preparación)</h2>
      <p className="erp-notice">
        Hoja auxiliar: no registra el arqueo ni cierra el turno. El cierre
        vigente se realiza en su formulario original. El detalle por
        denominación y la explicación se guardarán cuando se integre la base.
      </p>
      <p>
        Efectivo esperado al consultar: <strong>{sol(esperado)}</strong>.
        Actualiza el turno antes del cierre real.
      </p>
      <div className="erp-table-wrap">
        <table className="erp-table">
          <thead>
            <tr>
              <th>Denominación</th>
              <th>Cantidad</th>
              <th>Importe</th>
            </tr>
          </thead>
          <tbody>
            {denominaciones.map((d) => (
              <tr key={d}>
                <td>{sol(d)}</td>
                <td>
                  <input
                    aria-label={"Cantidad de " + sol(d)}
                    type="text"
                    inputMode="numeric"
                    maxLength={8}
                    value={conteo[d] ?? ""}
                    placeholder="0"
                    onChange={(e) => {
                      setConteo((old) => ({ ...old, [d]: e.target.value }));
                      setConfirmado(false);
                    }}
                  />
                </td>
                <td>
                  {/^\d{1,8}$/.test(conteo[d] ?? "")
                    ? sol(d * Number(conteo[d]))
                    : conteo[d]
                      ? "—"
                      : sol(0)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {r ? (
        <dl className="grid grid-cols-2 gap-2" aria-live="polite">
          <dt>Esperado</dt>
          <dd>{sol(r.esperado)}</dd>
          <dt>Contado</dt>
          <dd>{sol(r.contado)}</dd>
          <dt>{etiquetaDiferencia(r.diferencia)}</dt>
          <dd>{sol(Math.abs(r.diferencia))}</dd>
        </dl>
      ) : (
        <p role="alert">Hay cantidades inválidas.</p>
      )}
      <label>
        Explicación de diferencia
        <textarea
          maxLength={240}
          value={motivo}
          onChange={(e) => {
            setMotivo(e.target.value);
            setConfirmado(false);
          }}
          placeholder="Obligatoria si hay faltante o sobrante"
        />
      </label>
      <div className="flex gap-2 flex-wrap">
        <button type="button" className="btn" onClick={imprimir}>
          Validar conteo auxiliar
        </button>
        <button
          type="button"
          className="btn btn-outline"
          onClick={() => {
            setConteo({});
            setMotivo("");
            setError("");
            setConfirmado(false);
          }}
        >
          Limpiar
        </button>
      </div>
      {error && (
        <p role="alert" className="erp-notice">
          {error}
        </p>
      )}
      {confirmado && r && (
        <div role="status" className="erp-notice">
          Conteo auxiliar validado: {sol(r.contado)}. Copia este importe al
          formulario de cierre vigente si corresponde. No se ha guardado ni
          cerrado la caja.
        </div>
      )}
    </section>
  );
}
