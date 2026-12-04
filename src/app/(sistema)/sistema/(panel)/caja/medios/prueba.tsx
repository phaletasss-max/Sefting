"use client";
import { useState } from "react";
import {
  mediosCaja,
  validarCobroPrueba,
  resumenMedios,
  type CobroPrueba,
  type MedioCaja,
} from "@/lib/sistema/caja-control";
const sol = (n: number) => "S/ " + (n / 100).toFixed(2);
export function MediosPrueba() {
  const [cobros, setCobros] = useState<CobroPrueba[]>([]),
    [medio, setMedio] = useState<MedioCaja>("efectivo"),
    [importe, setImporte] = useState(""),
    [operacion, setOperacion] = useState(""),
    [error, setError] = useState("");
  const r = resumenMedios(cobros);
  function agregar() {
    const c = { medio, importe: importe.trim(), operacion: operacion.trim() };
    const e = validarCobroPrueba(c);
    if (e) {
      setError(e);
      return;
    }
    if (cobros.length >= 100) {
      setError("Máximo 100 movimientos de prueba.");
      return;
    }
    if (
      c.operacion &&
      cobros.some((x) => x.medio === c.medio && x.operacion === c.operacion)
    ) {
      setError("Operación de prueba repetida para este medio.");
      return;
    }
    setCobros((old) => [...old, c]);
    setImporte("");
    setOperacion("");
    setError("");
  }
  return (
    <div className="grid gap-4">
      <section className="erp-panel erp-card">
        <h2>Registrar cobro ficticio</h2>
        <label>
          Medio
          <select
            value={medio}
            onChange={(e) => {
              setMedio(e.target.value as MedioCaja);
              setOperacion("");
            }}
          >
            {mediosCaja.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        <label>
          Importe S/
          <input
            inputMode="decimal"
            value={importe}
            maxLength={13}
            onChange={(e) => setImporte(e.target.value)}
          />
        </label>
        <label>
          Número de operación (obligatorio para Yape y Plin)
          <input
            value={operacion}
            maxLength={60}
            onChange={(e) => setOperacion(e.target.value)}
          />
        </label>
        <button type="button" className="btn" onClick={agregar}>
          Añadir cobro de prueba
        </button>
        {error && <p role="alert">{error}</p>}
      </section>
      <section className="erp-panel erp-card">
        <h2>Resumen simulado por medio</h2>
        <dl className="grid grid-cols-2 gap-2">
          {mediosCaja.map((m) => (
            <div key={m}>
              <dt>{m}</dt>
              <dd>{sol(r?.totales[m] ?? 0)}</dd>
            </div>
          ))}
          <div>
            <dt>Efectivo físico</dt>
            <dd>{sol(r?.efectivo ?? 0)}</dd>
          </div>
          <div>
            <dt>Otros medios</dt>
            <dd>{sol(r?.otros ?? 0)}</dd>
          </div>
          <div>
            <dt>Total</dt>
            <dd>{sol(r?.total ?? 0)}</dd>
          </div>
        </dl>
        <h3>Movimientos de prueba</h3>
        {cobros.map((c, i) => (
          <div key={i} className="flex flex-wrap gap-2">
            <span>
              {c.medio} · S/ {c.importe} · {c.operacion || "Sin operación"}
            </span>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => setCobros((old) => old.filter((_, j) => j !== i))}
            >
              Quitar
            </button>
          </div>
        ))}
      </section>
    </div>
  );
}
