"use client";
import { useActionState } from "react";
import { probarGmail } from "./actions";

export function ProbarGmail() {
  const [estado, accion, enviando] = useActionState(probarGmail, { error: "" });
  return (
    <form action={accion}>
      <button className="btn" disabled={enviando}>
        {enviando ? "Enviando…" : "Enviarme un correo de prueba"}
      </button>
      {(estado.error || estado.ok) && (
        <p className="erp-notice mt-3" role={estado.error ? "alert" : "status"}>
          {estado.error || estado.ok}
        </p>
      )}
    </form>
  );
}
