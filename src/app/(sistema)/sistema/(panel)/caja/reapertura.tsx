"use client";

import { useActionState } from "react";
import { reabrirTurno, type EstadoReapertura } from "./actions";

/** Reapertura de un turno cerrado hoy (PT-10.2). Solo admin; la base vuelve a validar todo. */
export function FormularioReapertura({ turno }: { turno: string }) {
  const [feedback, action, pending] = useActionState<
    EstadoReapertura,
    FormData
  >(reabrirTurno, { error: "" });
  return (
    <form action={action} className="erp-form grid gap-3">
      <input type="hidden" name="turno" value={turno} />
      <p>
        El cierre actual no se borra: queda en el historial del turno como
        reabierto, con tu nombre, la hora y el motivo. El operador podrá
        registrar cobros y movimientos y deberá volver a cerrar con arqueo.
      </p>
      <label>
        Motivo de la reapertura
        <textarea
          name="motivo"
          required
          minLength={3}
          maxLength={240}
          defaultValue={feedback.motivo ?? ""}
          key={feedback.motivo ?? ""}
        />
      </label>
      <button className="btn" disabled={pending}>
        {pending ? "Reabriendo…" : "Reabrir turno"}
      </button>
      {feedback.error && (
        <p className="erp-notice" role="alert">
          {feedback.error}
        </p>
      )}
    </form>
  );
}
