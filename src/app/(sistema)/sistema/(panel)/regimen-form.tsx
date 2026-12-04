"use client";

import { useActionState } from "react";
import { guardarRegimen } from "./dashboard-actions";
import { regimenesTributarios } from "@/lib/sistema/regimenes";

export function FormularioRegimen({ actual }: { actual: string | null }) {
  const [estado, action, pending] = useActionState(guardarRegimen, {
    error: "",
    ok: "",
  });
  return (
    <form action={action} className="erp-form erp-inline-form">
      <label>
        Régimen tributario{" "}
        <select name="regimen" defaultValue={actual ?? ""} required>
          <option value="" disabled>
            Sin definir
          </option>
          {Object.entries(regimenesTributarios).map(([valor, etiqueta]) => (
            <option key={valor} value={valor}>
              {etiqueta}
            </option>
          ))}
        </select>
      </label>
      <button className="btn btn-outline" disabled={pending}>
        Guardar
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
