"use client";

import { useActionState, useState } from "react";
import { armarMensaje, type ClavePlantilla } from "@/lib/sistema/plantillas";
import { guardarPlantilla, type EstadoPlantilla } from "./actions";

const ejemplo = {
  cliente: "Juan Pérez",
  placa: "ABC123",
  enlace: "https://sefting.example/o/…",
  total: "S/ 236.00",
};

export function FormularioPlantilla({
  clave,
  cuerpo,
}: {
  clave: ClavePlantilla;
  cuerpo: string;
}) {
  const [estado, action, pending] = useActionState<EstadoPlantilla, FormData>(
    guardarPlantilla,
    { error: "", ok: "", intento: 0, cuerpo: null },
  );
  const inicial = estado.cuerpo ?? cuerpo;
  const [texto, setTexto] = useState(inicial);
  return (
    <form key={estado.intento} action={action} className="erp-form">
      <input type="hidden" name="clave" value={clave} />
      <label>
        Mensaje{" "}
        <textarea
          name="cuerpo"
          rows={4}
          required
          minLength={10}
          maxLength={1000}
          defaultValue={inicial}
          onChange={(e) => setTexto(e.target.value)}
        />
      </label>
      <p className="erp-muted">Vista previa: {armarMensaje(texto, ejemplo)}</p>
      <div className="flex gap-2">
        <button className="btn" disabled={pending}>
          {pending ? "Guardando…" : "Guardar"}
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
