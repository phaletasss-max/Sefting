"use client";
import { useState } from "react";
import { evaluarReapertura } from "@/lib/sistema/caja-control";
export function ReaperturaPrueba({
  cerrada,
  otroAbierto,
  ahora,
}: {
  cerrada: string;
  otroAbierto: boolean;
  ahora: string;
}) {
  const [motivo, setMotivo] = useState(""),
    [resultado, setResultado] = useState("");
  return (
    <section className="erp-panel erp-card">
      <h2>Reapertura administrativa (evaluación auxiliar)</h2>
      <p className="erp-notice">
        No reabre ni solicita autorización real. Evalúa las condiciones sobre la
        consulta actual; la autorización y auditoría transaccional se
        implementarán después.
      </p>
      <label>
        Motivo de reapertura
        <textarea
          value={motivo}
          maxLength={240}
          onChange={(e) => {
            setMotivo(e.target.value);
            setResultado("");
          }}
        />
      </label>
      <button
        type="button"
        className="btn btn-outline"
        onClick={() =>
          setResultado(
            evaluarReapertura("admin", cerrada, ahora, otroAbierto, motivo) ||
              "Cumple condiciones preliminares. No se ha reabierto el turno.",
          )
        }
      >
        Evaluar condiciones
      </button>
      {resultado && <p role="status">{resultado}</p>}
    </section>
  );
}
