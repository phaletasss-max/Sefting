"use client";

import { useActionState } from "react";
import { Desplegable } from "@/components/sistema/desplegable";
import type { Transicion } from "@/lib/sistema/orden-trabajo";
import { FormularioActa, type InicialActa } from "../formulario-acta";
import {
  actualizarIngresoOrden,
  cambiarEstadoOrden,
  cancelarOrden,
  retirarVehiculoCancelado,
  type EstadoOrden,
} from "./actions";

const inicial: EstadoOrden = { error: "", ok: "", valores: null, intento: 0 };

/** Botones de cambio de estado; los que exigen nota abren un campo antes de confirmar. */
export function CambiarEstadoOrden({
  visita,
  orden,
  transiciones,
}: {
  visita: string;
  orden: string;
  transiciones: Transicion[];
}) {
  const [estado, action, pending] = useActionState(cambiarEstadoOrden, inicial);
  if (!transiciones.length) return null;
  return (
    <div className="mt-3">
      <div className="erp-acciones-desplegables">
        {transiciones.map((t) =>
          t.nota ? (
            <Desplegable
              key={t.estado}
              etiqueta={t.boton}
              etiquetaAbierta="Cancelar"
            >
              <form action={action} className="erp-form erp-fields">
                <input type="hidden" name="visita" value={visita} />
                <input type="hidden" name="orden" value={orden} />
                <input type="hidden" name="estado" value={t.estado} />
                <label>
                  {t.nota}
                  <textarea
                    name="nota"
                    required
                    minLength={2}
                    maxLength={500}
                    defaultValue={
                      estado.valores?.estado === t.estado
                        ? estado.valores.nota
                        : ""
                    }
                  />
                </label>
                <button className="btn" disabled={pending}>
                  {pending ? "Guardando…" : "Confirmar"}
                </button>
              </form>
            </Desplegable>
          ) : (
            <form action={action} key={t.estado}>
              <input type="hidden" name="visita" value={visita} />
              <input type="hidden" name="orden" value={orden} />
              <input type="hidden" name="estado" value={t.estado} />
              <button className="btn" disabled={pending}>
                {t.boton}
              </button>
            </form>
          ),
        )}
      </div>
      <Mensajes estado={estado} />
    </div>
  );
}

export function CancelarOrden({
  visita,
  orden,
}: {
  visita: string;
  orden: string;
}) {
  const [estado, action, pending] = useActionState(cancelarOrden, inicial);
  return (
    <Desplegable etiqueta="Cancelar la orden" etiquetaAbierta="No cancelar">
      <p className="erp-muted text-sm">
        La cotización deja de estar vigente y el vehículo queda listo para salir
        sin cobro, con su acta de salida.
      </p>
      <form
        key={estado.intento}
        action={action}
        className="erp-form erp-fields"
      >
        <input type="hidden" name="visita" value={visita} />
        <input type="hidden" name="orden" value={orden} />
        <label>
          Motivo de la cancelación
          <textarea
            name="motivo"
            required
            minLength={3}
            maxLength={240}
            defaultValue={estado.valores?.motivo ?? ""}
          />
        </label>
        <button className="btn" disabled={pending}>
          {pending ? "Cancelando…" : "Confirmar cancelación"}
        </button>
      </form>
      <Mensajes estado={estado} />
    </Desplegable>
  );
}

export function RetirarVehiculoCancelado({
  visita,
  kilometraje,
  inicialActa,
}: {
  visita: string;
  kilometraje: number;
  inicialActa: InicialActa;
}) {
  return (
    <Desplegable
      panel
      etiqueta="Registrar la salida del vehículo"
      etiquetaAbierta="Cancelar"
    >
      <p className="erp-muted text-sm">
        Revisa el vehículo con quien lo recibe. Se genera el acta de salida con
        el motivo de la cancelación.
      </p>
      <FormularioActa
        accion={retirarVehiculoCancelado}
        tipo="salida"
        ocultos={{ visita }}
        inicial={{ ...inicialActa, kilometraje }}
        kilometrajeMinimo={kilometraje}
        boton="Generar acta de salida"
      />
    </Desplegable>
  );
}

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
