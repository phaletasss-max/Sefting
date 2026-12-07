"use client";

import { useActionState } from "react";
import { guardarUbicacion } from "./actions";

type Ubicacion = {
  id: string;
  nombre: string;
  activo: boolean;
  orden?: number;
  exclusiva?: boolean;
};

export function FormularioUbicacion({
  tipo,
  ubicacion,
}: {
  tipo: "sede" | "bahia";
  ubicacion: Ubicacion;
}) {
  const [estado, action, pending] = useActionState(guardarUbicacion, {
    error: "",
    ok: "",
  });
  return (
    <form action={action} className="erp-form">
      <input type="hidden" name="id" value={ubicacion.id} />
      <input type="hidden" name="tipo" value={tipo} />
      <label>
        Nombre
        <input
          name="nombre"
          required
          minLength={2}
          maxLength={tipo === "sede" ? 80 : 40}
          defaultValue={ubicacion.nombre}
        />
      </label>
      <label>
        Estado
        <select name="activo" defaultValue={ubicacion.activo ? "si" : "no"}>
          <option value="si">Activo</option>
          <option value="no">Inactivo</option>
        </select>
      </label>
      {tipo === "bahia" && (
        <>
          <label>
            Orden
            <input name="orden" type="number" min={0} max={9999} required
              defaultValue={ubicacion.orden ?? 1000} />
          </label>
          <label>
            Capacidad
            <select name="exclusiva" defaultValue={ubicacion.exclusiva === false ? "no" : "si"}>
              <option value="si">Un vehículo</option>
              <option value="no">Varios vehículos</option>
            </select>
          </label>
        </>
      )}
      <button className="btn" disabled={pending}>
        {pending ? "Guardando…" : "Guardar ubicación"}
      </button>
      {estado.error && <p role="alert" className="erp-notice">{estado.error}</p>}
      {estado.ok && <p role="status">{estado.ok}</p>}
    </form>
  );
}
