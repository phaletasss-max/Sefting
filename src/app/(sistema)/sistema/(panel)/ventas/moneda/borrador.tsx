"use client";
import { useState } from "react";
import {
  crearVentaMoneda,
  agregarCobroMoneda,
  resumenMoneda,
  convertirCentimos,
  type Moneda,
  type VentaMoneda,
} from "@/lib/sistema/moneda-borrador";
import { importeCentimos } from "@/lib/sistema/caja-control";
const dinero = (n: number, m: Moneda) =>
  new Intl.NumberFormat("es-PE", { style: "currency", currency: m }).format(
    n / 100,
  );
export function MonedaBorrador() {
  const [moneda, setMoneda] = useState<Moneda>("USD"),
    [total, setTotal] = useState("100"),
    [tasa, setTasa] = useState("3.50"),
    [fecha, setFecha] = useState("2026-12-04"),
    [venta, setVenta] = useState<VentaMoneda | null>(null),
    [medio, setMedio] = useState<Moneda>("PEN"),
    [importe, setImporte] = useState("350"),
    [tc, setTc] = useState("3.50"),
    [dia, setDia] = useState("2026-12-04"),
    [error, setError] = useState("");
  const r = venta ? resumenMoneda(venta) : null;
  const n = importeCentimos(importe),
    estimado =
      venta && n !== null
        ? convertirCentimos(n, medio, venta.moneda, tc)
        : null;
  return (
    <div className="grid gap-4">
      <section className="erp-panel erp-card">
        <h2>Cotización / venta ficticia</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>
            Moneda
            <select
              disabled={!!venta}
              value={moneda}
              onChange={(e) => setMoneda(e.target.value as Moneda)}
            >
              <option>PEN</option>
              <option>USD</option>
            </select>
          </label>
          <label>
            Total
            <input
              disabled={!!venta}
              inputMode="decimal"
              maxLength={13}
              value={total}
              onChange={(e) => setTotal(e.target.value)}
            />
          </label>
          <label>
            Tipo de cambio PEN por USD
            <input
              disabled={!!venta}
              inputMode="decimal"
              maxLength={11}
              value={tasa}
              onChange={(e) => setTasa(e.target.value)}
            />
          </label>
          <label>
            Fecha ficticia
            <input
              disabled={!!venta}
              type="date"
              value={fecha}
              onChange={(e) => setFecha(e.target.value)}
            />
          </label>
        </div>
        <button
          type="button"
          className="btn"
          disabled={!!venta}
          onClick={() => {
            const v = crearVentaMoneda(moneda, total, tasa, fecha);
            if (!v) {
              setError("Importe, fecha o tasa inválidos.");
              return;
            }
            setVenta(v);
            setDia(v.fecha);
            setTc(v.tasa);
            setError("");
          }}
        >
          Fijar venta de prueba
        </button>
      </section>
      {venta && r && (
        <>
          <section className="erp-panel erp-card">
            <h2>Saldo de la venta</h2>
            <dl className="grid gap-3 sm:grid-cols-2">
              <div>
                <dt>Total original</dt>
                <dd>{dinero(venta.total, venta.moneda)}</dd>
              </div>
              <div>
                <dt>Equivalente original PEN</dt>
                <dd>{dinero(venta.totalPen, "PEN")}</dd>
              </div>
              <div>
                <dt>Aplicado en moneda original</dt>
                <dd>{dinero(r.aplicado, venta.moneda)}</dd>
              </div>
              <div>
                <dt>Saldo pendiente</dt>
                <dd>{dinero(r.saldo, venta.moneda)}</dd>
              </div>
              <div>
                <dt>Saldo a tasa histórica</dt>
                <dd>{dinero(r.saldoHistoricoPen, "PEN")}</dd>
              </div>
              <div>
                <dt>Cobros equivalentes PEN a sus tasas</dt>
                <dd>{dinero(r.recibidoPen, "PEN")}</dd>
              </div>
              <div>
                <dt>Diferencia referencial respecto a tasa histórica</dt>
                <dd>{dinero(r.diferenciaReferencial, "PEN")}</dd>
              </div>
            </dl>
            <p className="erp-muted">
              La diferencia es ilustrativa, no un asiento contable ni cálculo
              tributario.
            </p>
          </section>
          <section className="erp-panel erp-card">
            <h2>Cobro ficticio</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <label>
                Moneda recibida
                <select
                  value={medio}
                  onChange={(e) => setMedio(e.target.value as Moneda)}
                >
                  <option>PEN</option>
                  <option>USD</option>
                </select>
              </label>
              <label>
                Importe
                <input
                  inputMode="decimal"
                  maxLength={13}
                  value={importe}
                  onChange={(e) => setImporte(e.target.value)}
                />
              </label>
              <label>
                Tasa PEN por USD del cobro
                <input
                  inputMode="decimal"
                  maxLength={11}
                  value={tc}
                  onChange={(e) => setTc(e.target.value)}
                />
              </label>
              <label>
                Fecha de cobro ficticia
                <input
                  type="date"
                  value={dia}
                  onChange={(e) => setDia(e.target.value)}
                />
              </label>
            </div>
            <p>
              Aplicación estimada:{" "}
              {estimado === null ? "—" : dinero(estimado, venta.moneda)}
            </p>
            <button
              type="button"
              className="btn"
              disabled={r.saldo === 0}
              onClick={() => {
                const c = agregarCobroMoneda(venta, {
                  moneda: medio,
                  importe,
                  tasa: tc,
                  fecha: dia,
                });
                if (!c.ok) {
                  setError(c.error);
                  return;
                }
                setVenta(c.venta);
                setImporte("");
                setError("");
              }}
            >
              Añadir cobro de prueba
            </button>
          </section>
          <section className="erp-panel erp-card">
            <h2>Historial de cobros</h2>
            <div className="erp-table-wrap">
              <table className="erp-table">
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Recibido</th>
                    <th>Tipo de cambio</th>
                    <th>Aplicado</th>
                    <th>Equivalente PEN</th>
                  </tr>
                </thead>
                <tbody>
                  {venta.cobros.map((c, i) => (
                    <tr key={i}>
                      <td>{c.fecha}</td>
                      <td>{dinero(c.importe, c.moneda)}</td>
                      <td>{c.tasa}</td>
                      <td>{dinero(c.aplicado, venta.moneda)}</td>
                      <td>{dinero(c.equivalentePen, "PEN")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!venta.cobros.length && <p>Sin cobros de prueba.</p>}
          </section>
        </>
      )}
      {error && (
        <p role="alert" className="erp-notice">
          {error}
        </p>
      )}
      <button
        type="button"
        className="btn btn-outline"
        onClick={() => {
          setVenta(null);
          setError("");
        }}
      >
        Reiniciar simulación
      </button>
    </div>
  );
}
