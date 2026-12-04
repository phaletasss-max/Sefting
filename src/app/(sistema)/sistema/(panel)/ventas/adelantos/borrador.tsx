"use client";
import { useState } from "react";
import {
  libroAdelantosInicial,
  nuevoAdelanto,
  cambiarAdelantos,
  resumenAdelantos,
  type ResultadoAdelanto,
} from "@/lib/sistema/adelantos-borrador";
import {
  mediosCaja,
  type MedioCaja,
  importeCentimos,
} from "@/lib/sistema/caja-control";
const sol = (n: number) => "S/ " + (n / 100).toFixed(2);
export function AdelantosBorrador() {
  const [libro, setLibro] = useState(libroAdelantosInicial),
    [total, setTotal] = useState("300"),
    [importe, setImporte] = useState("100"),
    [medio, setMedio] = useState<MedioCaja>("efectivo"),
    [operacion, setOperacion] = useState(""),
    [fecha, setFecha] = useState("2026-12-04"),
    [error, setError] = useState("");
  const r = resumenAdelantos(libro);
  function aplicar(r: ResultadoAdelanto) {
    if (r.ok) {
      setLibro(r.libro);
      setError("");
    } else setError(r.error);
  }
  function registrar() {
    const r = nuevoAdelanto(libro, {
      importe: importe.trim(),
      medio,
      operacion,
      fecha,
    });
    aplicar(r);
    if (r.ok) {
      setImporte("");
      setOperacion("");
    }
  }
  return (
    <div className="grid gap-4">
      <section className="erp-panel erp-card">
        <h2>Cotización ficticia aprobada</h2>
        <p>Estado de prueba: {libro.estado}</p>
        <label>
          Importe de la cotización (S/)
          <input
            inputMode="decimal"
            value={total}
            disabled={libro.adelantos.length > 0 || libro.estado !== "aprobada"}
            onChange={(e) => setTotal(e.target.value)}
            maxLength={13}
          />
        </label>
        <button
          className="btn btn-outline"
          type="button"
          disabled={libro.adelantos.length > 0 || libro.estado !== "aprobada"}
          onClick={() => {
            const n = importeCentimos(total);
            if (n === null) {
              setError("Importe inválido.");
              return;
            }
            setLibro((old) => ({ ...old, total: n }));
            setError("");
          }}
        >
          Fijar importe de prueba
        </button>
        <dl className="grid grid-cols-2 gap-2">
          <dt>Total fijado</dt>
          <dd>{sol(libro.total)}</dd>
          <dt>Adelantos recibidos</dt>
          <dd>{sol(r.recibido)}</dd>
          <dt>Adelantos disponibles</dt>
          <dd>{sol(r.disponible)}</dd>
          <dt>Aplicados a venta</dt>
          <dd>{sol(r.aplicado)}</dd>
          <dt>Devueltos</dt>
          <dd>{sol(r.devuelto)}</dd>
          <dt>Saldo a favor</dt>
          <dd>{sol(r.favor)}</dd>
          <dt>Saldo de venta</dt>
          <dd>{r.saldo === null ? "Sin venta" : sol(r.saldo)}</dd>
          <dt>Pendiente estimado antes de venta</dt>
          <dd>
            {r.pendienteEstimado === null ? "—" : sol(r.pendienteEstimado)}
          </dd>
        </dl>
      </section>
      {libro.estado === "aprobada" && (
        <section className="erp-panel erp-card">
          <h2>Adelanto de prueba</h2>
          <div className="grid gap-3 sm:grid-cols-2">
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
              Referencia ficticia (obligatoria Yape/Plin)
              <input
                value={operacion}
                maxLength={60}
                onChange={(e) => setOperacion(e.target.value)}
              />
            </label>
            <label>
              Fecha de cobro ficticia
              <input
                type="date"
                value={fecha}
                onChange={(e) => setFecha(e.target.value)}
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn" onClick={registrar}>
              Añadir adelanto de prueba
            </button>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => aplicar(cambiarAdelantos(libro, "venta"))}
            >
              Simular venta y aplicar adelantos
            </button>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => aplicar(cambiarAdelantos(libro, "anular"))}
            >
              Simular anulación de cotización
            </button>
          </div>
        </section>
      )}
      {error && (
        <p role="alert" className="erp-notice">
          {error}
        </p>
      )}
      <section className="erp-panel erp-card">
        <h2>Historial de adelantos ficticios</h2>
        <p>
          Aplicar un adelanto no genera otro ingreso de efectivo. La fecha
          original del cobro se conserva.
        </p>
        <div className="erp-table-wrap">
          <table className="erp-table">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Medio</th>
                <th>Importe</th>
                <th>Referencia</th>
                <th>Estado</th>
                <th>Acción</th>
              </tr>
            </thead>
            <tbody>
              {libro.adelantos.map((a) => (
                <tr key={a.id}>
                  <td>{a.fecha}</td>
                  <td>{a.medio}</td>
                  <td>{sol(a.importe)}</td>
                  <td>{a.operacion || "—"}</td>
                  <td>{a.estado}</td>
                  <td>
                    {libro.estado === "anulada" &&
                      a.estado === "disponible" && (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            className="btn btn-outline"
                            onClick={() =>
                              aplicar(cambiarAdelantos(libro, "devolver", a.id))
                            }
                          >
                            Simular devolución
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline"
                            onClick={() =>
                              aplicar(cambiarAdelantos(libro, "favor", a.id))
                            }
                          >
                            Saldo a favor de prueba
                          </button>
                        </div>
                      )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!libro.adelantos.length && <p>Sin adelantos de prueba.</p>}
      </section>
      <button
        type="button"
        className="btn btn-outline"
        onClick={() => {
          setLibro(libroAdelantosInicial());
          setTotal("300");
          setImporte("100");
          setOperacion("");
          setError("");
        }}
      >
        Reiniciar simulación
      </button>
    </div>
  );
}
