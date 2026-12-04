"use client";
import { useState } from "react";
import {
  libroInicial,
  saldosBanco,
  registrarBanco,
  conciliarBanco,
  resumenBanco,
  tiposBanco,
  type TipoBanco,
} from "@/lib/sistema/bancos-borrador";
import { importeCentimos } from "@/lib/sistema/caja-control";
const sol = (n: number) => "S/ " + (n / 100).toFixed(2);
const etiquetas: Record<TipoBanco, string> = {
  deposito: "Depósito desde caja",
  transferencia: "Transferencia entre cuentas",
  cobro_transferencia: "Cobro por transferencia",
  cobro_yape: "Cobro Yape",
  cobro_plin: "Cobro Plin",
  pago_proveedor: "Pago a proveedor",
};
export function BancosBorrador() {
  const [libro, setLibro] = useState(libroInicial),
    [tipo, setTipo] = useState<TipoBanco>("deposito"),
    [origen, setOrigen] = useState("A"),
    [destino, setDestino] = useState("B"),
    [importe, setImporte] = useState(""),
    [fecha, setFecha] = useState("2026-12-04"),
    [referencia, setReferencia] = useState(""),
    [error, setError] = useState(""),
    [cuenta, setCuenta] = useState("A"),
    [mes, setMes] = useState("2026-12"),
    [extracto, setExtracto] = useState("");
  const saldos = saldosBanco(libro),
    r = resumenBanco(libro, cuenta, mes);
  const valor =
    extracto === "0" || extracto === "0.00" || extracto === "0,00"
      ? 0
      : importeCentimos(extracto);
  function agregar() {
    const r = registrarBanco(libro, {
      tipo,
      origen,
      destino,
      importe: importe.trim(),
      fecha,
      referencia,
    });
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setLibro(r.libro);
    setError("");
    setImporte("");
    setReferencia("");
  }
  const nombre = (id: string) =>
    id === "caja"
      ? "Caja ficticia"
      : id === "externo"
        ? "Externo"
        : (libro.cuentas.find((c) => c.id === id)?.nombre ?? id);
  return (
    <div className="grid gap-4">
      <section className="erp-panel erp-card">
        <h2>Saldos de prueba</h2>
        <dl className="grid gap-3 sm:grid-cols-3">
          <div>
            <dt>Efectivo en caja</dt>
            <dd className="text-xl font-semibold">{sol(saldos.caja)}</dd>
          </div>
          {libro.cuentas.map((c) => (
            <div key={c.id}>
              <dt>{c.nombre}</dt>
              <dd className="text-xl font-semibold">{sol(saldos[c.id])}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="erp-panel erp-card">
        <h2>Movimientos ficticios</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>
            Operación
            <select
              value={tipo}
              onChange={(e) => setTipo(e.target.value as TipoBanco)}
            >
              {tiposBanco.map((t) => (
                <option key={t} value={t}>
                  {etiquetas[t]}
                </option>
              ))}
            </select>
          </label>
          {(tipo === "transferencia" || tipo === "pago_proveedor") && (
            <label>
              Cuenta de origen
              <select
                value={origen}
                onChange={(e) => setOrigen(e.target.value)}
              >
                {libro.cuentas.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            </label>
          )}
          {tipo !== "pago_proveedor" && (
            <label>
              Cuenta de destino
              <select
                value={destino}
                onChange={(e) => setDestino(e.target.value)}
              >
                {libro.cuentas.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Importe S/
            <input
              inputMode="decimal"
              value={importe}
              onChange={(e) => setImporte(e.target.value)}
              maxLength={13}
            />
          </label>
          <label>
            Fecha de prueba
            <input
              type="date"
              value={fecha}
              onChange={(e) => setFecha(e.target.value)}
            />
          </label>
          <label>
            Referencia ficticia
            <input
              value={referencia}
              maxLength={80}
              onChange={(e) => setReferencia(e.target.value)}
            />
          </label>
        </div>
        <button type="button" className="btn" onClick={agregar}>
          Añadir movimiento de prueba
        </button>
        {error && (
          <p role="alert" className="erp-notice">
            {error}
          </p>
        )}
        <div className="erp-table-wrap">
          <table className="erp-table">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Operación</th>
                <th>Origen</th>
                <th>Destino</th>
                <th>Importe</th>
                <th>Referencia</th>
              </tr>
            </thead>
            <tbody>
              {libro.movimientos.map((m) => (
                <tr key={m.id}>
                  <td>{m.fecha}</td>
                  <td>{etiquetas[m.tipo]}</td>
                  <td>{nombre(m.origen)}</td>
                  <td>{nombre(m.destino)}</td>
                  <td>{sol(m.importe)}</td>
                  <td>{m.referencia}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!libro.movimientos.length && <p>Sin movimientos de prueba.</p>}
      </section>
      <section className="erp-panel erp-card">
        <h2>Conciliación mensual de prueba</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>
            Cuenta
            <select
              value={cuenta}
              onChange={(e) => {
                setCuenta(e.target.value);
                setExtracto("");
              }}
            >
              {libro.cuentas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </label>
          <label>
            Mes
            <input
              type="month"
              value={mes}
              onChange={(e) => {
                setMes(e.target.value);
                setExtracto("");
              }}
            />
          </label>
          <label>
            Saldo final de extracto ficticio
            <input
              inputMode="decimal"
              value={extracto}
              maxLength={13}
              onChange={(e) => setExtracto(e.target.value)}
            />
          </label>
        </div>
        {r ? (
          <>
            <dl className="grid grid-cols-2 gap-2">
              <dt>Saldo inicial</dt>
              <dd>{sol(r.apertura)}</dd>
              <dt>Saldo final del libro</dt>
              <dd>{sol(r.cierre)}</dd>
              <dt>Movimientos pendientes</dt>
              <dd>{r.pendientes}</dd>
              <dt>Importe neto pendiente</dt>
              <dd>{sol(r.netoPendiente)}</dd>
              <dt>Saldo ajustado del extracto</dt>
              <dd>{valor === null ? "—" : sol(valor + r.netoPendiente)}</dd>
              <dt>Diferencia sin explicar</dt>
              <dd>
                {valor === null ? "—" : sol(r.cierre - valor - r.netoPendiente)}
              </dd>
            </dl>
            <p className="erp-muted">
              Marca los movimientos encontrados en el extracto. Un pendiente de
              una transferencia puede conciliarse independientemente en cada
              cuenta.
            </p>
            {r.movimientos.map((m) => (
              <label key={m.id} className="flex gap-2 items-center">
                <input
                  type="checkbox"
                  checked={m.conciliadas.includes(cuenta)}
                  onChange={(e) =>
                    setLibro((old) =>
                      conciliarBanco(old, m.id, cuenta, e.target.checked),
                    )
                  }
                />
                {m.fecha} · {m.referencia} ·{" "}
                {sol(m.destino === cuenta ? m.importe : -m.importe)}
              </label>
            ))}
          </>
        ) : (
          <p>Selecciona un mes válido.</p>
        )}
      </section>
      <button
        type="button"
        className="btn btn-outline"
        onClick={() => {
          setLibro(libroInicial());
          setError("");
          setExtracto("");
          setImporte("");
          setReferencia("");
        }}
      >
        Reiniciar datos ficticios
      </button>
    </div>
  );
}
