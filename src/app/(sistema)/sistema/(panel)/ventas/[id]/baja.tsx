"use client";

import { useActionState } from "react";
import { Desplegable } from "@/components/sistema/desplegable";
import { consultarBaja, emitirBaja, prepararBaja } from "./baja-actions";
import type { EstadoCpe } from "./cpe-actions";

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

/** PT-14.2: comunicar la baja de un comprobante aceptado, dentro de los 7 días. */
export function PrepararBaja({
  venta,
  diasRestantes,
}: {
  venta: string;
  diasRestantes: number;
}) {
  const [estado, action, pending] = useActionState(prepararBaja, inicial);
  return (
    <Desplegable etiqueta="Comunicar baja" etiquetaAbierta="Cancelar">
      <p className="erp-muted text-sm">
        Anula el comprobante ante SUNAT sin emitir nota de crédito. Solo dentro
        de los 7 días desde su emisión
        {diasRestantes >= 0
          ? ` (quedan ${diasRestantes} día${diasRestantes === 1 ? "" : "s"})`
          : ""}
        . Cuando SUNAT la acepte, anula la venta para regresar los repuestos y
        el dinero.
      </p>
      <form action={action} className="erp-form erp-fields">
        <input type="hidden" name="venta" value={venta} />
        <label>
          Motivo de la baja
          <input
            name="motivo"
            required
            minLength={3}
            maxLength={100}
            placeholder="Por ejemplo: error en el RUC del cliente"
          />
        </label>
        <div>
          <button className="btn btn-outline" disabled={pending}>
            {pending ? "Reservando…" : "Reservar baja"}
          </button>
        </div>
        <Mensajes estado={estado} />
      </form>
    </Desplegable>
  );
}

export function AccionBaja({
  venta,
  accion,
}: {
  venta: string;
  accion: "emitir" | "consultar";
}) {
  const [estado, action, pending] = useActionState(
    accion === "emitir" ? emitirBaja : consultarBaja,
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
            ? "Enviar baja a SUNAT"
            : "Consultar estado de la baja"}
      </button>
      <Mensajes estado={estado} />
    </form>
  );
}
