"use client";

import { useActionState, useState } from "react";
import {
  consultarComprobante,
  emitirComprobante,
  type EstadoCpe,
  prepararComprobante,
} from "./cpe-actions";

const inicial: EstadoCpe = { error: "", ok: "" };

function Mensajes({ estado }: { estado: EstadoCpe }) {
  return (
    <>
      {estado.error && (
        <p className="erp-notice" role="alert">
          {estado.error}
        </p>
      )}
      {estado.ok && <p role="status">{estado.ok}</p>}
    </>
  );
}

export function PrepararComprobante({
  venta,
  cliente,
  documento,
}: {
  venta: string;
  cliente: string;
  documento: string | null;
}) {
  const [tipo, setTipo] = useState<"boleta" | "factura">(
    documento?.length === 11 ? "factura" : "boleta",
  );
  const [estado, action, pending] = useActionState(
    prepararComprobante,
    inicial,
  );
  return (
    <form action={action} className="erp-form erp-fields">
      <input type="hidden" name="venta" value={venta} />
      <label>
        Tipo
        <select
          name="tipo"
          value={tipo}
          onChange={(e) => setTipo(e.target.value as typeof tipo)}
        >
          <option value="boleta">Boleta (DNI)</option>
          <option value="factura">Factura (RUC)</option>
        </select>
      </label>
      <label>
        {tipo === "factura" ? "Razón social" : "Nombre del cliente"}
        <input
          name="receptor"
          required
          minLength={2}
          maxLength={120}
          defaultValue={cliente}
        />
      </label>
      <label>
        {tipo === "factura" ? "RUC" : "DNI"}
        <input
          key={tipo}
          name="documento"
          required
          inputMode="numeric"
          pattern={tipo === "factura" ? "[0-9]{11}" : "[0-9]{8}"}
          maxLength={tipo === "factura" ? 11 : 8}
          defaultValue={
            documento?.length === (tipo === "factura" ? 11 : 8) ? documento : ""
          }
        />
      </label>
      <label>
        Dirección{tipo === "boleta" && " (opcional)"}
        <input
          name="direccion"
          required={tipo === "factura"}
          minLength={tipo === "factura" ? 3 : 0}
          maxLength={200}
        />
      </label>
      <div>
        <button className="btn" disabled={pending}>
          Reservar {tipo}
        </button>
      </div>
      <Mensajes estado={estado} />
    </form>
  );
}

export function AccionComprobante({
  venta,
  accion,
}: {
  venta: string;
  accion: "emitir" | "consultar";
}) {
  const [estado, action, pending] = useActionState(
    accion === "emitir" ? emitirComprobante : consultarComprobante,
    inicial,
  );
  return (
    <form action={action} className="erp-form">
      <input type="hidden" name="venta" value={venta} />
      <button
        className={accion === "emitir" ? "btn" : "btn btn-outline"}
        disabled={pending}
      >
        {pending
          ? "Enviando…"
          : accion === "emitir"
            ? "Enviar a SUNAT"
            : "Consultar estado"}
      </button>
      <Mensajes estado={estado} />
    </form>
  );
}
