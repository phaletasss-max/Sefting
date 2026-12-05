"use client";

import { useActionState } from "react";
import {
  cambiarPropietario,
  desvincularCliente,
  vincularCliente,
  type EstadoVinculo,
} from "./propietarios-actions";

const inicial: EstadoVinculo = { error: "", ok: "", valores: null };
type Cliente = { id: string; nombre: string };

function Estado({ estado }: { estado: EstadoVinculo }) {
  if (estado.error)
    return (
      <p className="erp-notice" role="alert">
        {estado.error}
      </p>
    );
  return estado.ok ? <p role="status">{estado.ok}</p> : null;
}

function ElegirCliente({
  clientes,
  etiqueta,
  valor,
}: {
  clientes: Cliente[];
  etiqueta: string;
  valor?: string;
}) {
  return (
    <label>
      {etiqueta}
      <select name="cliente" required defaultValue={valor ?? ""}>
        <option value="">Elige un cliente</option>
        {clientes.map((c) => (
          <option key={c.id} value={c.id}>
            {c.nombre}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Reemplaza al propietario principal (compraventa, paso a una flota, corrección). */
export function CambiarPropietario({
  vehiculo,
  clientes,
}: {
  vehiculo: string;
  clientes: Cliente[];
}) {
  const [estado, action, pending] = useActionState(cambiarPropietario, inicial);
  const v = estado.valores;
  return (
    <form
      key={estado.ok ? "listo" : "edicion"}
      action={action}
      className="erp-form erp-fields"
    >
      <input type="hidden" name="vehiculo" value={vehiculo} />
      <ElegirCliente
        clientes={clientes}
        etiqueta="Nuevo propietario principal"
        valor={v?.cliente}
      />
      <label>
        Desde
        <input type="date" name="desde" defaultValue={v?.desde ?? ""} />
      </label>
      <label>
        Motivo
        <input
          name="motivo"
          required
          maxLength={300}
          placeholder="Compraventa, pasa a la flota de la empresa…"
          defaultValue={v?.motivo ?? ""}
        />
      </label>
      <p className="erp-muted text-sm">
        Las visitas anteriores quedan a nombre de quien trajo el vehículo.
      </p>
      <div>
        <button className="btn" disabled={pending}>
          {pending ? "Guardando…" : "Cambiar propietario"}
        </button>
      </div>
      <Estado estado={estado} />
    </form>
  );
}

/** Agrega a un conductor o encargado del vehículo. */
export function VincularCliente({
  vehiculo,
  clientes,
}: {
  vehiculo: string;
  clientes: Cliente[];
}) {
  const [estado, action, pending] = useActionState(vincularCliente, inicial);
  const v = estado.valores;
  return (
    <form
      key={estado.ok ? "listo" : "edicion"}
      action={action}
      className="erp-form erp-fields"
    >
      <input type="hidden" name="vehiculo" value={vehiculo} />
      <ElegirCliente
        clientes={clientes}
        etiqueta="Cliente"
        valor={v?.cliente}
      />
      <label>
        Relación
        <select name="relacion" defaultValue={v?.relacion ?? "conductor"}>
          <option value="conductor">Conductor</option>
          <option value="encargado">Encargado</option>
        </select>
      </label>
      <label>
        Desde
        <input type="date" name="desde" defaultValue={v?.desde ?? ""} />
      </label>
      <div>
        <button className="btn" disabled={pending}>
          {pending ? "Guardando…" : "Agregar vínculo"}
        </button>
      </div>
      <Estado estado={estado} />
    </form>
  );
}

/** Cierra el vínculo de un conductor o encargado. */
export function CerrarVinculo({
  vehiculo,
  id,
}: {
  vehiculo: string;
  id: string;
}) {
  const [estado, action, pending] = useActionState(desvincularCliente, inicial);
  return (
    <form action={action} className="erp-form erp-fields">
      <input type="hidden" name="vehiculo" value={vehiculo} />
      <input type="hidden" name="id" value={id} />
      <label>
        Motivo
        <input
          name="motivo"
          required
          maxLength={300}
          placeholder="Dejó la empresa, ya no maneja el vehículo…"
          defaultValue={estado.valores?.motivo ?? ""}
        />
      </label>
      <div>
        <button className="btn btn-outline" disabled={pending}>
          {pending ? "Cerrando…" : "Cerrar vínculo"}
        </button>
      </div>
      <Estado estado={estado} />
    </form>
  );
}
