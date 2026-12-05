"use client";

import { useActionState } from "react";
import { Desplegable } from "@/components/sistema/desplegable";
import { actualizarIngresoOrden, type EstadoOrden } from "./actions";

const inicial: EstadoOrden = { error: "", ok: "", valores: null, intento: 0 };

export function Mensajes({ estado }: { estado: EstadoOrden }) {
  return (
    <>
      {estado.error && (
        <p className="erp-notice" role="alert">
          {estado.error}
        </p>
      )}
      {estado.ok && <p role="status">{estado.ok}</p>}
    </>
  );
}

export function EditarIngresoOrden({
  visita,
  orden,
  motivo,
  problemas,
}: {
  visita: string;
  orden: string;
  motivo: string | null;
  problemas: string | null;
}) {
  const [estado, action, pending] = useActionState(
    actualizarIngresoOrden,
    inicial,
  );
  const v = estado.valores;
  return (
    <Desplegable
      etiqueta={
        motivo ? "Corregir motivo de ingreso" : "Registrar motivo de ingreso"
      }
      etiquetaAbierta="Cancelar"
    >
      <form
        key={estado.intento}
        action={action}
        className="erp-form erp-fields"
      >
        <input type="hidden" name="visita" value={visita} />
        <input type="hidden" name="orden" value={orden} />
        <label>
          Motivo de ingreso
          <textarea
            name="motivo_ingreso"
            required
            minLength={3}
            maxLength={500}
            defaultValue={v?.motivo_ingreso ?? motivo ?? ""}
          />
        </label>
        <label>
          Problemas que reporta el cliente
          <textarea
            name="problemas_reportados"
            maxLength={2000}
            defaultValue={v?.problemas_reportados ?? problemas ?? ""}
          />
        </label>
        <button className="btn" disabled={pending}>
          {pending ? "Guardando…" : "Guardar"}
        </button>
      </form>
      <Mensajes estado={estado} />
    </Desplegable>
  );
}
