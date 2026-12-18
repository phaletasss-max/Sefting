"use client";

import { useActionState } from "react";
import { Desplegable } from "@/components/sistema/desplegable";
import {
  consultarNotaParcial,
  emitirNotaParcial,
  type EstadoNotaParcial,
  prepararNotaParcial,
} from "./nota-actions";

const inicial: EstadoNotaParcial = { error: "", ok: "" };

function Mensajes({ estado }: { estado: EstadoNotaParcial }) {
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

/** PT-09.3: reserva la NC parcial (tipo 07) de una propuesta de devolución. */
export function PrepararNotaParcial({
  venta,
  solicitud,
  motivo,
}: {
  venta: string;
  solicitud: string;
  motivo: string;
}) {
  const [estado, action, pending] = useActionState(
    prepararNotaParcial,
    inicial,
  );
  return (
    <Desplegable
      etiqueta="Preparar nota de crédito parcial"
      etiquetaAbierta="Cancelar"
    >
      <p className="erp-muted text-sm">
        La nota acredita exactamente las líneas, cantidades e importes de esta
        propuesta. Cuando SUNAT la acepte podrás ejecutar la devolución.
      </p>
      <form action={action} className="erp-form erp-fields">
        <input type="hidden" name="venta" value={venta} />
        <input type="hidden" name="solicitud" value={solicitud} />
        <label>
          Motivo de la nota
          <input
            name="motivo"
            required
            minLength={3}
            maxLength={240}
            defaultValue={motivo}
          />
        </label>
        <div>
          <button className="btn btn-outline" disabled={pending}>
            {pending ? "Reservando…" : "Reservar nota"}
          </button>
        </div>
        <Mensajes estado={estado} />
      </form>
    </Desplegable>
  );
}

export function AccionNotaParcial({
  nota,
  accion,
}: {
  nota: string;
  accion: "emitir" | "consultar";
}) {
  const [estado, action, pending] = useActionState(
    accion === "emitir" ? emitirNotaParcial : consultarNotaParcial,
    inicial,
  );
  return (
    <form action={action} className="erp-form">
      <input type="hidden" name="nota" value={nota} />
      <button className="btn btn-outline" disabled={pending}>
        {pending
          ? "Enviando…"
          : accion === "emitir"
            ? "Enviar nota a SUNAT"
            : "Consultar estado de la nota"}
      </button>
      <Mensajes estado={estado} />
    </form>
  );
}
