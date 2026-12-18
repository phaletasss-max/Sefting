"use client";

import { useActionState } from "react";
import { cambiarInterruptor, type EstadoInterruptor } from "./actions";
import type { NombreInterruptor } from "./datos";

const inicial: EstadoInterruptor = {
  error: "",
  ok: "",
  intento: 0,
  motivo: "",
};

export function CambiarInterruptor({
  interruptor,
  habilitado,
  bloqueado,
}: {
  interruptor: NombreInterruptor;
  habilitado: boolean;
  /** Motivo por el que no se puede habilitar todavía (depende de otro interruptor). */
  bloqueado?: string;
}) {
  const [estado, action, pending] = useActionState(cambiarInterruptor, inicial);
  if (bloqueado && !habilitado)
    return <p className="erp-muted text-sm">{bloqueado}</p>;
  return (
    <form key={estado.intento} action={action} className="erp-form erp-fields">
      <input type="hidden" name="interruptor" value={interruptor} />
      <input type="hidden" name="habilitado" value={habilitado ? "no" : "si"} />
      <label>
        Motivo del cambio
        <input
          name="motivo"
          required
          minLength={5}
          maxLength={240}
          defaultValue={estado.motivo}
          placeholder={
            habilitado
              ? "Por qué se deshabilita"
              : "Por qué se habilita y quién lo revisó"
          }
        />
      </label>
      {estado.error && (
        <p className="erp-notice" role="alert">
          {estado.error}
        </p>
      )}
      {estado.ok && <p role="status">{estado.ok}</p>}
      <div>
        <button
          className={habilitado ? "btn btn-outline" : "btn"}
          disabled={pending}
        >
          {pending ? "Guardando…" : habilitado ? "Deshabilitar" : "Habilitar"}
        </button>
      </div>
    </form>
  );
}
