"use client";

import { useActionState } from "react";
import { CamposTecnicos } from "../../datos-tecnicos";
import { actualizarFicha, type EstadoFicha } from "./ficha-actions";

const inicial: EstadoFicha = { error: "", ok: "", valores: null };

export type FichaVehiculo = {
  id: string;
  version: string | null;
  motor: string | null;
  combustible: string | null;
  transmision: string | null;
  anio: number | null;
  color: string | null;
  vin: string | null;
};

/** Edición de la ficha técnica del vehículo; conserva lo escrito si hay error. */
export function FormularioFicha({ vehiculo }: { vehiculo: FichaVehiculo }) {
  const [estado, action, pending] = useActionState(actualizarFicha, inicial);
  const v = estado.valores;
  const de = (k: keyof FichaVehiculo) =>
    v?.[k] ?? (vehiculo[k] == null ? "" : String(vehiculo[k]));
  return (
    <form
      key={estado.ok ? "guardado" : "edicion"}
      action={action}
      className="erp-form erp-fields"
    >
      <input type="hidden" name="id" value={vehiculo.id} />
      <CamposTecnicos
        inicial={{
          version: de("version"),
          motor: de("motor"),
          combustible: de("combustible"),
          transmision: de("transmision"),
        }}
      />
      <label>
        Año
        <input
          type="number"
          name="anio"
          min={1900}
          max={2100}
          defaultValue={de("anio")}
        />
      </label>
      <label>
        Color
        <input name="color" maxLength={40} defaultValue={de("color")} />
      </label>
      <label>
        VIN
        <input name="vin" maxLength={40} defaultValue={de("vin")} />
      </label>
      <div>
        <button className="btn" disabled={pending}>
          {pending ? "Guardando…" : "Guardar ficha"}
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
