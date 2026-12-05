"use client";

import { useActionState } from "react";
import {
  cambiarEstadoAlmacen,
  guardarAlmacen,
  type EstadoAlmacen,
} from "./actions";

type Opcion = { id: string; nombre: string };
export type Almacen = {
  id: string;
  codigo: string;
  nombre: string;
  sede_id: string | null;
  responsable_id: string | null;
  activo: boolean;
};

const inicial: EstadoAlmacen = { error: "", ok: "", valores: {} };

export function FormularioAlmacen({
  almacen,
  nuevo,
  sedes,
  responsables,
}: {
  almacen: Almacen;
  nuevo: boolean;
  sedes: Opcion[];
  responsables: Opcion[];
}) {
  const [estado, accion, guardando] = useActionState(guardarAlmacen, inicial);
  const valor = (campo: string, defecto: string | null) =>
    estado.valores[campo] ?? defecto ?? "";
  return (
    <form action={accion} className="erp-form erp-fields">
      <input type="hidden" name="id" value={almacen.id} />
      <input type="hidden" name="nuevo" value={nuevo ? "si" : "no"} />
      {nuevo ? (
        <label>
          Código{" "}
          <input
            name="codigo"
            required
            maxLength={40}
            pattern="[A-Za-z0-9._\-]+"
            placeholder="ALM02"
            defaultValue={valor("codigo", "")}
          />
        </label>
      ) : (
        <p className="erp-muted">Código: {almacen.codigo} (no cambia)</p>
      )}
      <label>
        Nombre{" "}
        <input
          name="nombre"
          required
          minLength={2}
          maxLength={80}
          defaultValue={valor("nombre", almacen.nombre)}
        />
      </label>
      <label>
        Sede{" "}
        <select name="sede" defaultValue={valor("sede", almacen.sede_id)}>
          <option value="">Sin sede</option>
          {sedes.map((sede) => (
            <option key={sede.id} value={sede.id}>
              {sede.nombre}
            </option>
          ))}
        </select>
      </label>
      <label>
        Responsable{" "}
        <select
          name="responsable"
          defaultValue={valor("responsable", almacen.responsable_id)}
        >
          <option value="">Sin responsable</option>
          {responsables.map((persona) => (
            <option key={persona.id} value={persona.id}>
              {persona.nombre}
            </option>
          ))}
        </select>
      </label>
      <div>
        <button className="btn" disabled={guardando}>
          {guardando
            ? "Guardando…"
            : nuevo
              ? "Registrar almacén"
              : "Guardar cambios"}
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

export function EstadoAlmacenBoton({ almacen }: { almacen: Almacen }) {
  const [estado, accion, guardando] = useActionState(
    cambiarEstadoAlmacen,
    inicial,
  );
  return (
    <form action={accion}>
      <input type="hidden" name="id" value={almacen.id} />
      <input type="hidden" name="activo" value={almacen.activo ? "no" : "si"} />
      <button className="btn btn-outline" disabled={guardando}>
        {almacen.activo ? "Desactivar" : "Activar"}
      </button>
      {estado.error && (
        <p className="erp-notice" role="alert">
          {estado.error}
        </p>
      )}
      {estado.ok && <p role="status">{estado.ok}</p>}
    </form>
  );
}
