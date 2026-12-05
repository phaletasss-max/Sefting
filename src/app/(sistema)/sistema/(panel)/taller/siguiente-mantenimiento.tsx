"use client";

import { useState } from "react";
import type { PropuestaMantenimiento } from "@/lib/sistema/mantenimiento-propuesta";

/**
 * Siguiente mantenimiento en el acta de salida (PT-17.1): viene propuesto según el
 * servicio hecho (intervalos del taller) y se puede corregir o no programar.
 */
export function SiguienteMantenimiento({
  propuesta,
  valores,
}: {
  propuesta: PropuestaMantenimiento | null;
  valores: Record<string, string> | null | undefined;
}) {
  const [programar, cambiar] = useState(
    valores ? valores.mant_programar === "si" : propuesta !== null,
  );
  const valor = (nombre: string, otro: string | number | null | undefined) =>
    valores?.[nombre] ?? (otro == null ? "" : String(otro));
  return (
    <fieldset className="erp-acta-span erp-acta-grupo">
      <legend>Siguiente mantenimiento</legend>
      {propuesta ? (
        <p className="erp-muted text-sm erp-acta-span">
          Propuesto por el servicio realizado:{" "}
          {[
            propuesta.intervalo_km &&
              `cada ${propuesta.intervalo_km.toLocaleString("es-PE")} km`,
            propuesta.meses &&
              `cada ${propuesta.meses} ${propuesta.meses === 1 ? "mes" : "meses"}`,
          ]
            .filter(Boolean)
            .join(" o ")}
          . Corrige los datos si hace falta.
        </p>
      ) : (
        <p className="erp-muted text-sm erp-acta-span">
          Ningún intervalo del taller coincide con el trabajo de esta visita;
          puedes programarlo a mano.
        </p>
      )}
      <label className="erp-acta-span">
        <span>
          <input
            type="checkbox"
            name="mant_programar"
            value="si"
            checked={programar}
            onChange={(e) => cambiar(e.target.checked)}
          />{" "}
          Programar el siguiente mantenimiento al entregar
        </span>
      </label>
      {programar && (
        <>
          <label className="erp-acta-span">
            Servicio
            <input
              name="mant_detalle"
              required
              minLength={2}
              maxLength={1000}
              defaultValue={valor("mant_detalle", propuesta?.detalle)}
            />
          </label>
          <label>
            Al kilometraje
            <input
              name="mant_km"
              type="number"
              inputMode="numeric"
              min={0}
              defaultValue={valor("mant_km", propuesta?.proximo_km)}
            />
          </label>
          <label>
            O en la fecha
            <input
              name="mant_fecha"
              type="date"
              defaultValue={valor("mant_fecha", propuesta?.proxima_fecha)}
            />
          </label>
        </>
      )}
    </fieldset>
  );
}
