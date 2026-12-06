"use client";

import { useActionState } from "react";
import { fusionarCliente, type EstadoFusion } from "./fusion-actions";

export type CandidatoFusion = {
  id: string;
  nombre: string;
  documento: string | null;
  telefono: string | null;
  vehiculos: number;
  visitas: number;
  mismo_documento: boolean;
};

const inicial: EstadoFusion = { error: "", ok: "", valores: null };

/** Elegir el duplicado y confirmar la fusión; conserva lo escrito si hay error. */
export function FormularioFusion({
  conservar,
  candidatos,
}: {
  conservar: string;
  candidatos: CandidatoFusion[];
}) {
  const [estado, action, pending] = useActionState(fusionarCliente, inicial);
  const v = estado.valores ?? {};
  if (estado.ok) return <p role="status">{estado.ok}</p>;
  return (
    <form action={action} className="erp-form erp-fields">
      <input type="hidden" name="conservar" value={conservar} />
      <fieldset>
        <legend>Cliente duplicado (quedará inactivo)</legend>
        {candidatos.map((c) => (
          <label key={c.id} className="flex items-start gap-2">
            <input
              type="radio"
              name="eliminar"
              value={c.id}
              defaultChecked={v.eliminar === c.id}
              required
            />
            <span>
              <strong>{c.nombre}</strong> · {c.documento ?? "Sin documento"}
              {c.telefono ? ` · ${c.telefono}` : ""} · {c.vehiculos} vehículos ·{" "}
              {c.visitas} visitas
              {c.mismo_documento && " · mismo documento"}
            </span>
          </label>
        ))}
      </fieldset>
      <label>
        Motivo
        <input
          name="motivo"
          required
          minLength={3}
          maxLength={240}
          defaultValue={v.motivo ?? ""}
          placeholder="Registrado dos veces con distinto nombre"
        />
      </label>
      <label className="flex items-start gap-2">
        <input
          type="checkbox"
          name="confirmo"
          value="si"
          defaultChecked={v.confirmo === "si"}
        />
        <span>
          Entiendo que los vehículos, visitas, cotizaciones, ventas y adelantos
          del duplicado pasarán a este cliente y que el duplicado quedará
          inactivo. No se puede deshacer desde el sistema.
        </span>
      </label>
      {estado.error && (
        <p role="alert" className="erp-notice">
          {estado.error}
        </p>
      )}
      <button className="btn" disabled={pending}>
        {pending ? "Fusionando…" : "Fusionar en este cliente"}
      </button>
    </form>
  );
}
