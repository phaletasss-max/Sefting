"use client";

import { useActionState } from "react";
import { Desplegable } from "@/components/sistema/desplegable";
import {
  editarCotizacion,
  type EstadoCorreccion,
  retirarSinTrabajo,
} from "./actions";

const inicial: EstadoCorreccion = { error: "", ok: "" };

function Mensajes({ estado }: { estado: EstadoCorreccion }) {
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

export function EditarCotizacion({
  visita,
  descripcion,
  subtotal,
  aprobada,
}: {
  visita: string;
  descripcion: string;
  subtotal: number;
  aprobada: boolean;
}) {
  const [estado, action, pending] = useActionState(editarCotizacion, inicial);
  return (
    <Desplegable etiqueta="Corregir cotización">
      {aprobada && (
        <p className="erp-muted text-sm">
          La cotización ya está aprobada: al corregirla vuelve a requerir la
          aprobación del cliente.
        </p>
      )}
      <form action={action} className="erp-form erp-fields">
        <input type="hidden" name="visita" value={visita} />
        <label>
          Descripción del trabajo
          <textarea
            name="descripcion"
            required
            minLength={2}
            maxLength={1000}
            defaultValue={descripcion}
          />
        </label>
        <label>
          Subtotal sin IGV
          <input
            name="subtotal"
            type="number"
            min={0}
            step=".01"
            required
            defaultValue={subtotal}
          />
        </label>
        <div>
          <button className="btn btn-outline" disabled={pending}>
            {pending ? "Guardando…" : "Guardar corrección"}
          </button>
        </div>
        <Mensajes estado={estado} />
      </form>
    </Desplegable>
  );
}

export function RetirarSinTrabajo({
  visita,
  kilometraje,
}: {
  visita: string;
  kilometraje: number;
}) {
  const [estado, action, pending] = useActionState(retirarSinTrabajo, inicial);
  return (
    <Desplegable
      panel
      etiqueta="Retirar el vehículo sin trabajo"
      etiquetaAbierta="Cancelar retiro"
    >
      <p className="erp-muted text-sm">
        Úsalo si el cliente no aprueba la cotización o se lleva el vehículo. La
        cotización queda rechazada y se genera el acta de salida.
      </p>
      <form action={action} className="erp-form erp-fields">
        <input type="hidden" name="visita" value={visita} />
        <label>
          Motivo
          <textarea name="motivo" required minLength={3} maxLength={240} />
        </label>
        <label>
          Kilometraje de salida
          <input
            name="kilometraje"
            type="number"
            min={kilometraje}
            defaultValue={kilometraje}
            required
          />
        </label>
        <div>
          <button className="btn btn-outline" disabled={pending}>
            {pending ? "Registrando…" : "Confirmar retiro"}
          </button>
        </div>
        <Mensajes estado={estado} />
      </form>
    </Desplegable>
  );
}
