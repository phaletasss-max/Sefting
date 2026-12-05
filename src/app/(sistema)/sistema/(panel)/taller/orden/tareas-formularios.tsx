"use client";

import { useActionState } from "react";
import { Desplegable } from "@/components/sistema/desplegable";
import type { EstadoOrden } from "./actions";
import { Mensajes } from "./formularios";
import {
  actualizarCostoHora,
  actualizarTareaOrden,
  agregarTareaOrden,
  anularTareaOrden,
  fijarTiempoEstandar,
} from "./tareas-actions";

const inicial: EstadoOrden = { error: "", ok: "", valores: null, intento: 0 };

type Opcion = { id: string; nombre: string };
export type Servicio = Opcion & { minutos: number | null };

export function AgregarTarea({
  visita,
  orden,
  servicios,
  mecanicos,
}: {
  visita: string;
  orden: string;
  servicios: Servicio[];
  mecanicos: Opcion[];
}) {
  const [estado, action, pending] = useActionState(agregarTareaOrden, inicial);
  const v = estado.valores;
  return (
    <Desplegable etiqueta="Agregar tarea" etiquetaAbierta="Cerrar">
      <form
        key={estado.intento}
        action={action}
        className="erp-form erp-fields"
      >
        <input type="hidden" name="visita" value={visita} />
        <input type="hidden" name="orden" value={orden} />
        <label>
          Servicio del catálogo
          <select name="producto" defaultValue={v?.producto ?? ""}>
            <option value="">Tarea libre (sin servicio)</option>
            {servicios.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nombre}
                {s.minutos ? ` · ${s.minutos} min` : " · sin tiempo estándar"}
              </option>
            ))}
          </select>
        </label>
        <label>
          Descripción
          <input
            name="descripcion"
            maxLength={240}
            placeholder="Si eliges un servicio, se usa su nombre"
            defaultValue={v?.descripcion ?? ""}
          />
        </label>
        <label>
          Minutos estándar
          <input
            name="minutos"
            inputMode="numeric"
            pattern="\d{1,4}"
            placeholder="Si eliges un servicio, se usa su tiempo"
            defaultValue={v?.minutos ?? ""}
          />
        </label>
        <label>
          Mecánico
          <select name="mecanico" defaultValue={v?.mecanico ?? ""}>
            <option value="">Sin asignar</option>
            {mecanicos.map((m) => (
              <option key={m.id} value={m.id}>
                {m.nombre}
              </option>
            ))}
          </select>
        </label>
        <button className="btn" disabled={pending}>
          {pending ? "Guardando…" : "Agregar tarea"}
        </button>
        <Mensajes estado={estado} />
      </form>
    </Desplegable>
  );
}

export function EditarTarea({
  visita,
  tarea,
  mecanico,
  minutos,
  mecanicos,
}: {
  visita: string;
  tarea: string;
  mecanico: string | null;
  minutos: number;
  mecanicos: Opcion[];
}) {
  const [estado, action, pending] = useActionState(
    actualizarTareaOrden,
    inicial,
  );
  const v = estado.valores;
  return (
    <Desplegable etiqueta="Cambiar" etiquetaAbierta="Cerrar">
      <form
        key={estado.intento}
        action={action}
        className="erp-form erp-fields"
      >
        <input type="hidden" name="visita" value={visita} />
        <input type="hidden" name="tarea" value={tarea} />
        <label>
          Mecánico
          <select name="mecanico" defaultValue={v?.mecanico ?? mecanico ?? ""}>
            <option value="">Sin asignar</option>
            {mecanicos.map((m) => (
              <option key={m.id} value={m.id}>
                {m.nombre}
              </option>
            ))}
          </select>
        </label>
        <label>
          Minutos estándar
          <input
            name="minutos"
            inputMode="numeric"
            pattern="\d{1,4}"
            required
            defaultValue={v?.minutos ?? String(minutos)}
          />
        </label>
        <button className="btn" disabled={pending}>
          Guardar
        </button>
        <Mensajes estado={estado} />
      </form>
    </Desplegable>
  );
}

export function AnularTarea({
  visita,
  tarea,
}: {
  visita: string;
  tarea: string;
}) {
  const [estado, action, pending] = useActionState(anularTareaOrden, inicial);
  return (
    <Desplegable etiqueta="Anular" etiquetaAbierta="No anular">
      <form action={action} className="erp-form erp-fields">
        <input type="hidden" name="visita" value={visita} />
        <input type="hidden" name="tarea" value={tarea} />
        <label>
          Motivo
          <input name="motivo" required minLength={3} maxLength={240} />
        </label>
        <button className="btn" disabled={pending}>
          Confirmar
        </button>
        <Mensajes estado={estado} />
      </form>
    </Desplegable>
  );
}

export function TiempoEstandar({ servicio }: { servicio: Servicio }) {
  const [estado, action, pending] = useActionState(
    fijarTiempoEstandar,
    inicial,
  );
  return (
    <form
      key={estado.intento}
      action={action}
      className="erp-form flex flex-wrap items-end gap-2"
    >
      <input type="hidden" name="producto" value={servicio.id} />
      <label>
        Minutos
        <input
          name="minutos"
          inputMode="numeric"
          pattern="\d{1,4}"
          required
          size={6}
          aria-label={"Minutos estándar de " + servicio.nombre}
          defaultValue={
            estado.valores?.minutos ?? String(servicio.minutos ?? "")
          }
        />
      </label>
      <button className="btn btn-outline" disabled={pending}>
        Guardar
      </button>
      <Mensajes estado={estado} />
    </form>
  );
}

export function CostoHora({ costo }: { costo: number | null }) {
  const [estado, action, pending] = useActionState(
    actualizarCostoHora,
    inicial,
  );
  return (
    <form
      key={estado.intento}
      action={action}
      className="erp-form flex flex-wrap items-end gap-2"
    >
      <label>
        Costo por hora (S/)
        <input
          name="costo"
          inputMode="decimal"
          pattern="\d{1,5}(\.\d{1,2})?"
          size={8}
          defaultValue={
            estado.valores?.costo ?? (costo === null ? "" : String(costo))
          }
        />
      </label>
      <button className="btn btn-outline" disabled={pending}>
        Guardar
      </button>
      <Mensajes estado={estado} />
    </form>
  );
}
