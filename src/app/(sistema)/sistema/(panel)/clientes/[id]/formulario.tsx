"use client";

import { useActionState } from "react";
import { actualizarCliente, type EstadoCliente } from "../actions";

const inicial: EstadoCliente = { error: "", ok: "" };

export function FormularioCliente({
  cliente,
  puedeDesactivar,
}: {
  cliente: {
    id: string;
    nombre: string;
    documento: string | null;
    telefono: string | null;
    activo: boolean;
  };
  puedeDesactivar: boolean;
}) {
  const [estado, action, pending] = useActionState(actualizarCliente, inicial);
  return (
    <form action={action} className="erp-form erp-fields">
      <input type="hidden" name="id" value={cliente.id} />
      <label>
        Nombre o razón social
        <input
          name="nombre"
          required
          minLength={2}
          maxLength={120}
          defaultValue={cliente.nombre}
        />
      </label>
      <label>
        DNI o RUC
        <input
          name="documento"
          maxLength={25}
          inputMode="numeric"
          defaultValue={cliente.documento ?? ""}
        />
      </label>
      <label>
        Teléfono
        <input
          name="telefono"
          type="tel"
          maxLength={25}
          defaultValue={cliente.telefono ?? ""}
        />
      </label>
      {puedeDesactivar ? (
        <label>
          Estado
          <select name="activo" defaultValue={cliente.activo ? "si" : "no"}>
            <option value="si">Activo</option>
            <option value="no">Inactivo</option>
          </select>
        </label>
      ) : (
        <input
          type="hidden"
          name="activo"
          value={cliente.activo ? "si" : "no"}
        />
      )}
      <div>
        <button className="btn" disabled={pending}>
          {pending ? "Guardando…" : "Guardar cambios"}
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
