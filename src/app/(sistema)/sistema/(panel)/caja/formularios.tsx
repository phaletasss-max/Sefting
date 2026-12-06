"use client";

import { useActionState, useState } from "react";
import {
  calcularArqueo,
  denominaciones,
  etiquetaDiferencia,
  type Conteo,
} from "@/lib/sistema/arqueo-caja";
import {
  abrirTurno,
  cerrarTurno,
  registrarMovimiento,
  type EstadoArqueo,
} from "./actions";

const estado = { error: "" };
const maximo = "9999999999.99";

export function FormularioApertura({ intento }: { intento: string }) {
  const [feedback, action, pending] = useActionState(abrirTurno, estado);
  const [id] = useState(intento);
  const [apertura, setApertura] = useState("");
  return (
    <form action={action} className="erp-form erp-fields">
      <input type="hidden" name="id" value={id} />
      <label>
        Efectivo de apertura
        <input
          name="apertura"
          type="number"
          min="0"
          max={maximo}
          step="0.01"
          required
          value={apertura}
          onChange={(event) => setApertura(event.target.value)}
        />
      </label>
      <button className="btn" disabled={pending}>
        {pending ? "Abriendo…" : "Abrir turno"}
      </button>
      {feedback.error && (
        <p className="erp-notice" role="alert">
          {feedback.error}
        </p>
      )}
    </form>
  );
}

export function FormularioMovimiento({
  turno,
  intento,
}: {
  turno: string;
  intento: string;
}) {
  const [feedback, action, pending] = useActionState(
    registrarMovimiento,
    estado,
  );
  const [id] = useState(intento);
  const [tipo, setTipo] = useState("ingreso");
  const [importe, setImporte] = useState("");
  const [concepto, setConcepto] = useState("");
  return (
    <form action={action} className="erp-form erp-fields">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="turno" value={turno} />
      <label>
        Movimiento
        <select
          name="tipo"
          value={tipo}
          onChange={(event) => setTipo(event.target.value)}
        >
          <option value="ingreso">Ingreso adicional</option>
          <option value="retiro">Retiro</option>
        </select>
      </label>
      <label>
        Importe en efectivo
        <input
          name="importe"
          type="number"
          min="0.01"
          max={maximo}
          step="0.01"
          required
          value={importe}
          onChange={(event) => setImporte(event.target.value)}
        />
      </label>
      <label>
        Concepto
        <input
          name="concepto"
          minLength={3}
          maxLength={200}
          required
          value={concepto}
          onChange={(event) => setConcepto(event.target.value)}
        />
      </label>
      <button className="btn" disabled={pending}>
        {pending ? "Guardando…" : "Registrar movimiento"}
      </button>
      {feedback.error && (
        <p className="erp-notice" role="alert">
          {feedback.error}
        </p>
      )}
    </form>
  );
}

const soles = (centimos: number) =>
  new Intl.NumberFormat("es-PE", { style: "currency", currency: "PEN" }).format(
    centimos / 100,
  );

/**
 * Cierre con arqueo por denominación (PT-10.1). La vista previa es solo una ayuda:
 * la base vuelve a calcular lo contado, lo compara con lo esperado y exige la explicación.
 */
export function FormularioCierre({
  turno,
  intento,
  esperado,
}: {
  turno: string;
  intento: string;
  esperado: number;
}) {
  const [feedback, action, pending] = useActionState<EstadoArqueo, FormData>(
    cerrarTurno,
    estado,
  );
  const [id] = useState(intento);
  const inicial = feedback.valores ?? {};
  const [conteo, setConteo] = useState<Conteo>(() =>
    Object.fromEntries(denominaciones.map((d) => [d, inicial["d_" + d] ?? ""])),
  );
  const previa = calcularArqueo(conteo, esperado);
  return (
    <form
      action={action}
      className="erp-form grid gap-3"
      key={JSON.stringify(feedback.valores ?? {})}
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="turno" value={turno} />
      <div className="erp-table-wrap">
        <table className="erp-table">
          <thead>
            <tr>
              <th>Billete o moneda</th>
              <th>Cantidad</th>
              <th>Importe</th>
            </tr>
          </thead>
          <tbody>
            {denominaciones.map((d) => {
              const valor = conteo[d] ?? "";
              return (
                <tr key={d}>
                  <td>{soles(d)}</td>
                  <td>
                    <input
                      name={"d_" + d}
                      aria-label={"Cantidad de " + soles(d)}
                      inputMode="numeric"
                      pattern="[0-9]{0,8}"
                      maxLength={8}
                      placeholder="0"
                      value={valor}
                      onChange={(event) =>
                        setConteo((anterior) => ({
                          ...anterior,
                          [d]: event.target.value,
                        }))
                      }
                    />
                  </td>
                  <td>
                    {/^\d{0,8}$/.test(valor)
                      ? soles(d * Number(valor || "0"))
                      : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {previa ? (
        <dl className="erp-fields" aria-live="polite">
          <div>
            <dt>Esperado</dt>
            <dd className="text-lg font-semibold">{soles(previa.esperado)}</dd>
          </div>
          <div>
            <dt>Contado</dt>
            <dd className="text-lg font-semibold">{soles(previa.contado)}</dd>
          </div>
          <div>
            <dt>{etiquetaDiferencia(previa.diferencia)}</dt>
            <dd className="text-lg font-semibold">
              {soles(Math.abs(previa.diferencia))}
            </dd>
          </div>
        </dl>
      ) : (
        <p role="alert" className="erp-notice">
          Hay cantidades inválidas: usa solo números enteros.
        </p>
      )}
      <label>
        Explicación de la diferencia
        <textarea
          name="explicacion"
          maxLength={240}
          defaultValue={inicial.explicacion ?? ""}
          placeholder="Obligatoria si hay faltante o sobrante"
        />
      </label>
      <button className="btn" disabled={pending}>
        {pending ? "Cerrando…" : "Cerrar turno y guardar arqueo"}
      </button>
      {feedback.error && (
        <p className="erp-notice" role="alert">
          {feedback.error}
        </p>
      )}
    </form>
  );
}
