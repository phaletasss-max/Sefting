"use client";

import { useActionState } from "react";
import { probarConexionSunat, type EstadoPrueba } from "./actions";

export function ProbarConexion() {
  const [resultado, action, pending] = useActionState<EstadoPrueba>(
    probarConexionSunat,
    null,
  );
  return (
    <form action={action} className="space-y-3">
      <button className="btn" disabled={pending}>
        {pending ? "Consultando al proveedor…" : "Probar conexión"}
      </button>
      {resultado && (
        <p
          className={resultado.ok ? undefined : "erp-notice"}
          role={resultado.ok ? "status" : "alert"}
        >
          {resultado.mensaje}
        </p>
      )}
    </form>
  );
}
