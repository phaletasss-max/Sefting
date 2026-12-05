"use client";

import { useActionState } from "react";
import {
  actualizarVencimientos,
  type EstadoVencimientos,
} from "./vencimientos-actions";

const inicial: EstadoVencimientos = { error: "", ok: "", valores: null };

/** Fechas de vencimiento del SOAT y de la revisión técnica del vehículo. */
export function FormularioVencimientos({
  vehiculo,
}: {
  vehiculo: {
    id: string;
    soat_vence: string | null;
    revision_tecnica_vence: string | null;
  };
}) {
  const [estado, action, pending] = useActionState(
    actualizarVencimientos,
    inicial,
  );
  const v = estado.valores;
  return (
    <form
      key={estado.ok ? "guardado" : "edicion"}
      action={action}
      className="erp-form erp-fields"
    >
      <input type="hidden" name="id" value={vehiculo.id} />
      <label>
        SOAT vence
        <input
          type="date"
          name="soat_vence"
          defaultValue={v?.soat_vence ?? vehiculo.soat_vence ?? ""}
        />
      </label>
      <label>
        Revisión técnica vence
        <input
          type="date"
          name="revision_tecnica_vence"
          defaultValue={
            v?.revision_tecnica_vence ?? vehiculo.revision_tecnica_vence ?? ""
          }
        />
      </label>
      <p className="erp-muted text-sm">
        El tablero del taller avisa 30 días antes. Deja vacío si no aplica.
      </p>
      <div>
        <button className="btn" disabled={pending}>
          {pending ? "Guardando…" : "Guardar vencimientos"}
        </button>
      </div>
      {estado.error && (
        <p className="erp-notice" role="alert">
          {estado.error}
        </p>
      )}
      {estado.ok && <p role="status">{estado.ok}</p>}
    </form>
  );
}
