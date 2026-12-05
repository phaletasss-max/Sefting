"use client";

import { useActionState } from "react";
import type { PlantillaChecklist } from "@/lib/sistema/catalogos";
import {
  guardarCategoria,
  guardarPunto,
  guardarServicio,
  type EstadoCatalogo,
} from "./actions";

const inicial: EstadoCatalogo = { error: "", ok: "" };

function Mensajes({ estado }: { estado: EstadoCatalogo }) {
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

function Activo({ valor }: { valor: boolean }) {
  return (
    <label>
      Estado{" "}
      <select name="activo" defaultValue={valor ? "si" : "no"}>
        <option value="si">Activo</option>
        <option value="no">Inactivo</option>
      </select>
    </label>
  );
}

export function FormularioPunto({
  plantilla,
  punto,
}: {
  plantilla: PlantillaChecklist;
  punto?: { id: string; etiqueta: string; orden: number; activo: boolean };
}) {
  const [estado, action, pending] = useActionState(guardarPunto, inicial);
  return (
    <form action={action} className="erp-form">
      <input type="hidden" name="id" value={punto?.id ?? ""} />
      <input type="hidden" name="plantilla" value={plantilla} />
      <div className="grid gap-3 sm:grid-cols-3">
        <label>
          Punto{" "}
          <input
            name="etiqueta"
            required
            minLength={2}
            maxLength={80}
            defaultValue={punto?.etiqueta}
            placeholder="Ej.: Extintor"
          />
        </label>
        <label>
          Orden{" "}
          <input
            name="orden"
            type="number"
            min={0}
            max={9999}
            required
            defaultValue={punto?.orden ?? 1000}
          />
        </label>
        <Activo valor={punto?.activo ?? true} />
      </div>
      <div className="flex gap-2">
        <button className="btn" disabled={pending}>
          {pending ? "Guardando…" : punto ? "Guardar punto" : "Agregar punto"}
        </button>
      </div>
      <Mensajes estado={estado} />
    </form>
  );
}

export function FormularioServicio({
  servicio,
}: {
  servicio: { id: string; precio: number | null; minutos: number | null };
}) {
  const [estado, action, pending] = useActionState(guardarServicio, inicial);
  return (
    <form action={action} className="erp-form">
      <input type="hidden" name="id" value={servicio.id} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          Precio con IGV (S/){" "}
          <input
            name="precio"
            inputMode="decimal"
            pattern="\d{1,8}(\.\d{1,2})?"
            defaultValue={servicio.precio ?? ""}
          />
        </label>
        <label>
          Tiempo estándar (minutos){" "}
          <input
            name="minutos"
            type="number"
            min={1}
            max={6000}
            defaultValue={servicio.minutos ?? ""}
          />
        </label>
      </div>
      <div className="flex gap-2">
        <button className="btn" disabled={pending}>
          {pending ? "Guardando…" : "Guardar servicio"}
        </button>
      </div>
      <Mensajes estado={estado} />
    </form>
  );
}

export function FormularioCategoria({
  categoria,
}: {
  categoria?: { id: string; nombre: string; activo: boolean };
}) {
  const [estado, action, pending] = useActionState(guardarCategoria, inicial);
  return (
    <form action={action} className="erp-form">
      <input type="hidden" name="id" value={categoria?.id ?? ""} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          Nombre{" "}
          <input
            name="nombre"
            required
            minLength={2}
            maxLength={60}
            defaultValue={categoria?.nombre}
          />
        </label>
        <Activo valor={categoria?.activo ?? true} />
      </div>
      {categoria && (
        <p className="erp-muted">
          Al cambiar el nombre, los artículos de esta categoría pasan al nombre
          nuevo.
        </p>
      )}
      <div className="flex gap-2">
        <button className="btn" disabled={pending}>
          {pending
            ? "Guardando…"
            : categoria
              ? "Guardar categoría"
              : "Agregar categoría"}
        </button>
      </div>
      <Mensajes estado={estado} />
    </form>
  );
}
