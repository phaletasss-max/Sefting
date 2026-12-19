"use client";

import { useActionState } from "react";
import { guardarTasaRenta, type EstadoTasa } from "./actions";

export function TasaRenta({ tasa }: { tasa: number | null }) {
  const [estado, action, pending] = useActionState<EstadoTasa, FormData>(
    guardarTasaRenta,
    { error: "", ok: "", valor: tasa === null ? "" : String(tasa) },
  );
  return (
    <form action={action} className="erp-form erp-inline-form">
      <label>
        Tasa mensual (%){" "}
        <input
          name="tasa"
          inputMode="decimal"
          pattern="[0-9]{1,2}([.,][0-9]{1,2})?"
          maxLength={5}
          defaultValue={estado.valor}
        />
      </label>
      <button className="btn btn-outline" disabled={pending}>
        {pending ? "Guardando…" : "Guardar tasa"}
      </button>
      {estado.error && (
        <p className="erp-notice" role="alert">
          {estado.error}
        </p>
      )}
      {estado.ok && <p role="status">{estado.ok}</p>}
    </form>
  );
}
