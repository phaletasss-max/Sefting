"use client";

import { useActionState } from "react";
import { Desplegable } from "@/components/sistema/desplegable";
import {
  aprobarOrden,
  devolverBorrador,
  enviarAprobacion,
  guardarTope,
  type EstadoAprobacion,
} from "./aprobacion-actions";

const inicial: EstadoAprobacion = { error: "", ok: "" };

function Mensajes({ estado }: { estado: EstadoAprobacion }) {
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

/** Botón de una acción de aprobación sobre la orden. */
export function AccionAprobacion({
  compra,
  accion,
}: {
  compra: string;
  accion: "enviar" | "aprobar";
}) {
  const [estado, action, pending] = useActionState(
    accion === "enviar" ? enviarAprobacion : aprobarOrden,
    inicial,
  );
  return (
    <form action={action} className="erp-form">
      <input type="hidden" name="id" value={compra} />
      <button className="btn" disabled={pending}>
        {pending
          ? "Guardando…"
          : accion === "enviar"
            ? "Enviar a aprobación"
            : "Aprobar orden"}
      </button>
      <Mensajes estado={estado} />
    </form>
  );
}

export function FormularioDevolverBorrador({ compra }: { compra: string }) {
  const [estado, action, pending] = useActionState(devolverBorrador, inicial);
  return (
    <Desplegable etiqueta="Devolver a borrador" etiquetaAbierta="Cancelar">
      <form action={action} className="erp-form">
        <input type="hidden" name="id" value={compra} />
        <label>
          Motivo (corrección o rechazo){" "}
          <input name="motivo" required minLength={3} maxLength={240} />
        </label>
        <button className="btn btn-outline" disabled={pending}>
          {pending ? "Guardando…" : "Devolver a borrador"}
        </button>
        <Mensajes estado={estado} />
      </form>
    </Desplegable>
  );
}

export function FormularioTopeAprobacion({ actual }: { actual: string }) {
  const [estado, action, pending] = useActionState(guardarTope, inicial);
  return (
    <form action={action} className="erp-form erp-fields">
      <label>
        Tope en soles
        <input
          name="tope"
          inputMode="decimal"
          required
          pattern="[0-9]{1,10}(\.[0-9]{1,2})?"
          defaultValue={actual}
        />
      </label>
      <label>
        Motivo del cambio
        <input name="motivo" required minLength={3} maxLength={240} />
      </label>
      <div>
        <button className="btn" disabled={pending}>
          {pending ? "Guardando…" : "Guardar tope"}
        </button>
      </div>
      <Mensajes estado={estado} />
    </form>
  );
}
