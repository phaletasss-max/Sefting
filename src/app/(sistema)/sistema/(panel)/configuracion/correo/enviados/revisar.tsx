"use client";
import { useActionState } from "react";
import { revisarCorreo } from "./actions";

export function RevisarCorreo({ id }: { id: string }) {
  const [estado, accion, guardando] = useActionState(revisarCorreo, {});
  return (
    <form action={accion}>
      <input type="hidden" name="id" value={id} />
      <div className="flex flex-wrap gap-2">
        <button
          className="btn btn-outline"
          name="salio"
          value="1"
          disabled={guardando}
        >
          Sí salió
        </button>
        <button
          className="btn btn-outline"
          name="salio"
          value="0"
          disabled={guardando}
        >
          No está en Enviados
        </button>
      </div>
      {estado.error && (
        <p className="erp-notice" role="alert">
          {estado.error}
        </p>
      )}
    </form>
  );
}
