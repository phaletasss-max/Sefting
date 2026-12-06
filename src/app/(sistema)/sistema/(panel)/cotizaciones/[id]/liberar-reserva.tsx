"use client";

import { useActionState } from "react";
import { Desplegable } from "@/components/sistema/desplegable";
import { liberarReserva, type EstadoReserva } from "./actions";

const inicial: EstadoReserva = { error: "", ok: "", motivo: "", intento: 0 };

/** Libera una reserva activa con su motivo. */
export function LiberarReserva({
  reserva,
  cotizacion,
  visita,
}: {
  reserva: string;
  cotizacion: string;
  visita: string | null;
}) {
  const [estado, action, pending] = useActionState(liberarReserva, inicial);
  return (
    <Desplegable etiqueta="Liberar" etiquetaAbierta="No liberar">
      <form key={estado.intento} action={action} className="erp-form">
        <input type="hidden" name="reserva" value={reserva} />
        <input type="hidden" name="cotizacion" value={cotizacion} />
        <input type="hidden" name="visita" value={visita ?? ""} />
        <label>
          Motivo
          <input
            name="motivo"
            required
            minLength={3}
            maxLength={240}
            defaultValue={estado.motivo}
          />
        </label>
        <button className="btn" disabled={pending}>
          {pending ? "Liberando…" : "Liberar reserva"}
        </button>
        {estado.error && (
          <p className="erp-notice" role="alert">
            {estado.error}
          </p>
        )}
        {estado.ok && <p role="status">{estado.ok}</p>}
      </form>
    </Desplegable>
  );
}
