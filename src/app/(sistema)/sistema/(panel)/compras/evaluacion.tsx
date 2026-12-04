"use client";
import { useState } from "react";
import { evaluarTopeCompra } from "@/lib/sistema/compra-control";
export function EvaluacionCompra({ total }: { total: number }) {
  const [tope, setTope] = useState(""),
    [rol, setRol] = useState<"admin" | "vendedor">("vendedor");
  const r = evaluarTopeCompra(Math.round(total * 100), tope, rol);
  return (
    <section className="erp-panel erp-card">
      <h2>Evaluación de aprobación (auxiliar)</h2>
      <p className="erp-notice">
        Simula un futuro tope de aprobación. No guarda configuración, no
        autoriza la orden ni modifica recepción. El acceso real sigue limitado a
        administración.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          Tope ficticio en soles
          <input
            inputMode="decimal"
            value={tope}
            maxLength={15}
            onChange={(e) => setTope(e.target.value)}
            placeholder="Introduce un monto de prueba"
          />
        </label>
        <label>
          Rol de prueba
          <select
            value={rol}
            onChange={(e) => setRol(e.target.value as "admin" | "vendedor")}
          >
            <option value="vendedor">Vendedor</option>
            <option value="admin">Administrador</option>
          </select>
        </label>
      </div>
      <p role="status">
        {r
          ? (r.requiereAdmin
              ? "Supera el tope ficticio. "
              : "Dentro del tope ficticio. ") +
            (r.puedeAprobar
              ? "Rol elegible según la regla de prueba."
              : "Requeriría aprobación administrativa.")
          : "Indica un tope válido para evaluar."}
      </p>
    </section>
  );
}
