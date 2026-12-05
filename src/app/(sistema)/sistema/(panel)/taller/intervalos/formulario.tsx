"use client";

import { useActionState } from "react";
import { guardarIntervalo, type EstadoIntervalo } from "./actions";

const inicial: EstadoIntervalo = { error: "", ok: "", valores: null };

export type Intervalo = {
  id: string;
  servicio: string;
  palabra_clave: string;
  km: number | null;
  meses: number | null;
  activo: boolean;
};

/** Alta o corrección de un intervalo; conserva lo escrito si hay error. */
export function FormularioIntervalo({ intervalo }: { intervalo?: Intervalo }) {
  const [estado, action, pending] = useActionState(guardarIntervalo, inicial);
  const v = estado.valores;
  const de = (k: keyof Intervalo) =>
    v?.[k] ?? (intervalo?.[k] == null ? "" : String(intervalo[k]));
  return (
    <form
      key={estado.ok ? "guardado" : "edicion"}
      action={action}
      className="erp-form erp-fields"
    >
      <input type="hidden" name="id" value={intervalo?.id ?? ""} />
      <label>
        Servicio
        <input
          name="servicio"
          required
          maxLength={80}
          placeholder="Cambio de aceite"
          defaultValue={de("servicio")}
        />
      </label>
      <label>
        Palabra clave en el trabajo
        <input
          name="palabra_clave"
          required
          maxLength={40}
          placeholder="aceite"
          defaultValue={de("palabra_clave")}
        />
      </label>
      <label>
        Cada (km)
        <input
          name="km"
          type="number"
          min={100}
          max={200000}
          defaultValue={de("km")}
        />
      </label>
      <label>
        Cada (meses)
        <input
          name="meses"
          type="number"
          min={1}
          max={60}
          defaultValue={de("meses")}
        />
      </label>
      <label>
        <span>
          <input
            type="checkbox"
            name="activo"
            value="si"
            defaultChecked={v ? v.activo === "si" : (intervalo?.activo ?? true)}
          />{" "}
          Activo
        </span>
      </label>
      <div>
        <button className="btn" disabled={pending}>
          {pending ? "Guardando…" : intervalo ? "Guardar cambios" : "Agregar"}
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
