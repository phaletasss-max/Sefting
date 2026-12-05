"use client";

import { useActionState, useState } from "react";
import { tiposDocumento } from "@/lib/sistema/facturacion";
import { registrarDocumento } from "./actions";

export function FormularioDocumento({
  id,
  visita,
  receptor,
  documento,
  detalle,
  permitidos = ["boleta", "factura"],
  explicacion = "",
}: {
  id: string;
  visita: string;
  receptor: string;
  documento: string;
  detalle: string;
  /** Comprobantes que permite el régimen vigente (PT-32.2). */
  permitidos?: readonly string[];
  explicacion?: string;
}) {
  const [state, action, pending] = useActionState(registrarDocumento, {
    error: "",
  });
  const [tipo, setTipo] = useState("constancia");
  const [nombre, setNombre] = useState(receptor);
  const [identificacion, setIdentificacion] = useState(documento);
  const [servicio, setServicio] = useState(detalle);
  const [subtotal, setSubtotal] = useState("");
  const [impuesto, setImpuesto] = useState("");

  return (
    <form action={action} className="erp-form erp-fields">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="visita" value={visita} />
      <label>
        Tipo de documento
        <select
          name="tipo"
          value={tipo}
          onChange={(event) => setTipo(event.target.value)}
        >
          {Object.entries(tiposDocumento)
            .filter(([key]) => key === "constancia" || permitidos.includes(key))
            .map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
        </select>
      </label>
      {!permitidos.includes("factura") && explicacion && (
        <p className="erp-muted text-sm sm:col-span-2">{explicacion}</p>
      )}
      <label>
        Nombre o razón social
        <input
          name="receptor"
          required
          minLength={2}
          maxLength={120}
          value={nombre}
          onChange={(event) => setNombre(event.target.value)}
        />
      </label>
      <label>
        {tipo === "factura"
          ? "RUC (11 dígitos)"
          : "Documento del receptor (opcional)"}
        <input
          name="documento"
          maxLength={tipo === "factura" ? 11 : 32}
          required={tipo === "factura"}
          pattern={tipo === "factura" ? "[0-9]{11}" : undefined}
          value={identificacion}
          onChange={(event) => setIdentificacion(event.target.value)}
        />
      </label>
      <label>
        Detalle del servicio
        <textarea
          name="detalle"
          required
          minLength={3}
          maxLength={1000}
          value={servicio}
          onChange={(event) => setServicio(event.target.value)}
        />
      </label>
      <label>
        Subtotal en soles
        <input
          name="subtotal"
          value={subtotal}
          onChange={(event) => setSubtotal(event.target.value)}
          inputMode="decimal"
          pattern="[0-9]{1,8}([.,][0-9]{1,2})?"
          required
        />
      </label>
      <label>
        Impuesto en soles
        <input
          name="impuesto"
          value={impuesto}
          onChange={(event) => setImpuesto(event.target.value)}
          inputMode="decimal"
          pattern="[0-9]{1,8}([.,][0-9]{1,2})?"
          required
        />
      </label>
      <p>
        Registra los importes del servicio. El sistema suma el subtotal y el
        impuesto al guardar.
      </p>
      {state.error && (
        <p role="alert" className="erp-notice">
          {state.error}
        </p>
      )}
      <button disabled={pending}>
        {pending ? "Guardando…" : "Guardar documento"}
      </button>
    </form>
  );
}
