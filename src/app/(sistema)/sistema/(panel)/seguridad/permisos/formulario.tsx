"use client";

import { useActionState } from "react";
import { guardarPermisos, type EstadoPermiso } from "./actions";

const inicial: EstadoPermiso = { error: "", ok: "", intento: 0, valores: null };

export function FormularioPermiso({
  accion,
  roles,
  permitidos,
}: {
  accion: string;
  roles: { codigo: string; nombre: string }[];
  permitidos: string[];
}) {
  const [estado, action, pending] = useActionState(guardarPermisos, inicial);
  const marcados = estado.valores?.roles ?? permitidos;
  return (
    <form key={estado.intento} action={action} className="erp-form">
      <input type="hidden" name="accion" value={accion} />
      <p>Roles con permiso</p>
      <div className="erp-opciones" role="group" aria-label="Roles con permiso">
        {roles.map((rol) => (
          <label key={rol.codigo}>
            <input
              type="checkbox"
              name="rol"
              value={rol.codigo}
              defaultChecked={marcados.includes(rol.codigo)}
            />{" "}
            {rol.nombre}
          </label>
        ))}
      </div>
      <label>
        Motivo del cambio
        <input
          name="motivo"
          required
          minLength={3}
          maxLength={240}
          defaultValue={estado.valores?.motivo ?? ""}
          placeholder="Por qué cambia este permiso"
        />
      </label>
      {estado.error && (
        <p className="erp-notice" role="alert">
          {estado.error}
        </p>
      )}
      {estado.ok && <p role="status">{estado.ok}</p>}
      <button className="btn" disabled={pending}>
        {pending ? "Guardando…" : "Guardar permiso"}
      </button>
    </form>
  );
}
