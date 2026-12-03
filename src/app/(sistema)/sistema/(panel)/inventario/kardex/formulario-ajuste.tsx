"use client";

import { useActionState, useState } from "react";
import { registrarAjuste } from "./actions";

export function FormularioAjuste({
  producto,
  almacen,
  intento,
}: {
  producto: string;
  almacen: string;
  intento: string;
}) {
  const [respuesta, accion, guardando] = useActionState(registrarAjuste, {
    error: "",
  });
  const [id] = useState(intento);
  const [variacion, setVariacion] = useState("");

  return (
    <form action={accion} className="erp-form">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="producto" value={producto} />
      <input type="hidden" name="almacen" value={almacen} />
      <label>
        Variación
        <input
          name="variacion"
          type="number"
          step="0.0001"
          value={variacion}
          onChange={(evento) => setVariacion(evento.target.value)}
          required
        />
      </label>
      <button className="btn btn-outline" disabled={guardando}>
        {guardando ? "Guardando…" : "Guardar ajuste"}
      </button>
      {respuesta.error && (
        <p role="alert" className="erp-notice">
          {respuesta.error}
        </p>
      )}
    </form>
  );
}
